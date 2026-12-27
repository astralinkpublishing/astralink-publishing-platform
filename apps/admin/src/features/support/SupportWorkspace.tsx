import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Headphones,
  Lock,
  Plus,
  Search,
  Send,
  X,
} from 'lucide-react';
import {
  actionRequired,
  authorSupportView,
  categories,
  createTicket,
  nextStates,
  simulateAuthorReply,
  states,
  supportTotals,
  updateTicket,
} from './supportModel';
import type { Category, Priority, State, SupportState, Ticket } from './supportModel';
import type { AuthorRef, ProjectState } from '../projects/projectModel';
import {
  Button,
  EmptyState,
  Input,
  Section,
  Select,
  Status,
  Table,
  Tabs,
} from '@/design-system';
import type { StatusTone, TableColumn } from '@/design-system';
import { cn } from '@/lib/utils';

type Props = {
  state: SupportState;
  projects: ProjectState;
  authors: AuthorRef[];
  preview?: boolean;
  onChange: (s: SupportState) => void | Promise<void>;
  selected: string;
  navigate: (id: string) => void;
};

type SortKey = 'priority_recent' | 'recent' | 'oldest' | 'subject';

const PAGE_SIZE = 10;
const now = () => new Date().toISOString();

const textareaClass =
  'w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 py-2 text-[13px] text-[var(--ds-text)] placeholder:text-[var(--ds-text-muted)] transition-[border-color,box-shadow] duration-[var(--motion-fast)] focus-visible:outline-none focus-visible:border-[var(--ds-navy)] focus-visible:shadow-[var(--focus-ring)]';

function ticketStatusTone(t: Ticket): StatusTone {
  if (t.state === 'resolved' || t.state === 'closed') return 'success';
  if (actionRequired(t)) return 'warning';
  return 'info';
}

function Detail({ preview, ticket: t, state, authors, onChange, navigate }: Props & { ticket: Ticket }) {
  const [mode, setMode] = useState<'reply' | 'note' | 'author' | 'preview'>('reply');
  const [message, setMessage] = useState('');
  const [status, setStatus] = useState('');
  const [priority, setPriority] = useState<Priority>(t.priority);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const authorView = authorSupportView(state, t.authorId).find((x) => x.id === t.id);
  const authorName = authors.find((a) => a.id === t.authorId)?.name ?? t.authorId;

  const [saving, setSaving] = useState(false);
  async function save(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const next =
        mode === 'author'
          ? simulateAuthorReply(state, t.id, t.authorId, t.revision, message, now())
          : updateTicket(
              state,
              t.id,
              t.revision,
              {
                text: message,
                internal: mode === 'note',
                state: status ? (status as State) : undefined,
                priority,
              },
              now(),
            );
      await onChange(next);
      setMessage('');
      setStatus('');
      setSuccess(preview ? 'Demo ticket updated for this session only. No server save.' : 'Support ticket updated. No external WhatsApp or email message was sent.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update ticket.');
    } finally {
      setSaving(false);
    }
  }

  const nextStatusOptions = [
    { value: '', label: 'Keep current status' },
    ...nextStates(t)
      .filter((s) => mode !== 'note' || s !== 'resolved')
      .map((s) => ({ value: s, label: states[s] })),
  ];

  const renderComposeArea = (activeMode: 'reply' | 'note' | 'author') => {
    if (t.state === 'closed') {
      return (
        <p className="text-[13px] text-[var(--ds-text-muted)]">
          Closed conversation is read-only.
        </p>
      );
    }
    if (activeMode === 'author' && t.state === 'resolved') {
      return (
        <p className="text-[13px] text-[var(--ds-text-muted)]">
          Reopen through the publisher workflow to continue this resolved ticket.
        </p>
      );
    }

    return (
      <form className="space-y-4" onSubmit={save}>
        <fieldset disabled={saving} className="space-y-4 min-w-0">
        <div className="flex flex-col gap-1.5">
          <label className="text-[12px] font-semibold text-[var(--ds-slate)]">
            {activeMode === 'note'
              ? 'Private staff note (hidden from author)'
              : activeMode === 'author'
                ? 'Simulated author reply'
                : 'Author-visible reply'}
            {activeMode === 'author' && <span className="text-[var(--ds-copper)]"> *</span>}
          </label>
          <textarea
            rows={4}
            maxLength={4000}
            required={activeMode === 'author'}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder={
              activeMode === 'note'
                ? 'Internal editorial or operations context not visible to the author...'
                : 'Write a clear, helpful message...'
            }
            className={textareaClass}
          />
        </div>

        {activeMode !== 'author' && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              label="Priority"
              value={priority}
              onValueChange={(v) => setPriority(v as Priority)}
              options={[
                { value: 'normal', label: 'Normal' },
                { value: 'high', label: 'High' },
              ]}
            />
            <Select
              label="Change status"
              value={status}
              onValueChange={setStatus}
              options={nextStatusOptions}
            />
          </div>
        )}

        <Button type="submit" variant="primary" size="sm" leadingIcon={<Send className="size-3.5" />}>
          {activeMode === 'author'
            ? 'Record author reply'
            : activeMode === 'note'
              ? 'Save internal note'
              : 'Save reply & update'}
        </Button>
        </fieldset>
      </form>
    );
  };

  return (
    <Section
      title={t.subject}
      description={`${t.id} · ${t.category} · ${authorName}`}
      action={
        <div className="flex flex-wrap items-center gap-2">
          <Status
            tone={t.priority === 'high' ? 'warning' : 'neutral'}
            label={t.priority === 'high' ? 'High priority' : 'Normal priority'}
          />
          <Status tone={ticketStatusTone(t)} label={states[t.state]} />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label="Close ticket"
            onClick={() => navigate('')}
          >
            <X className="size-4" />
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        {/* Contextual Record Links */}
        <div className="grid grid-cols-2 gap-3 rounded-[var(--radius-control-lg)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] p-4 sm:grid-cols-4">
          <div>
            <div className="text-[11px] font-medium text-[var(--ds-text-muted)]">Author</div>
            <a
              href={'#/authors/' + t.authorId}
              className="mt-0.5 inline-flex items-center gap-1 text-[13px] font-semibold text-[var(--ds-navy)] hover:underline"
            >
              {authorName} <ExternalLink className="size-3" />
            </a>
          </div>
          <div>
            <div className="text-[11px] font-medium text-[var(--ds-text-muted)]">Project</div>
            {t.projectId ? (
              <a
                href={'#/projects/' + t.projectId}
                className="mt-0.5 inline-flex items-center gap-1 text-[13px] font-semibold text-[var(--ds-navy)] hover:underline"
              >
                Open project <ExternalLink className="size-3" />
              </a>
            ) : (
              <div className="mt-0.5 text-[13px] font-medium text-[var(--ds-text)]">
                General request
              </div>
            )}
          </div>
          <div>
            <div className="text-[11px] font-medium text-[var(--ds-text-muted)]">Source</div>
            <div className="mt-0.5 text-[13px] font-medium text-[var(--ds-text)]">
              {t.source === 'portal_demo' ? 'Author Portal' : 'Manual intake'}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-medium text-[var(--ds-text-muted)]">Updated</div>
            <div className="mt-0.5 text-[13px] font-medium tabular-nums text-[var(--ds-text)]">
              {new Date(t.updatedAt).toLocaleDateString()}
            </div>
          </div>
        </div>

        {/* Conversation Thread */}
        <div className="space-y-2.5">
          <h3 className="text-[14px] font-bold text-[var(--ds-text)]">Conversation</h3>
          <div className="space-y-2.5">
            {t.messages.map((m) => (
              <article
                key={m.id}
                className={cn(
                  'rounded-[var(--radius-control-lg)] border p-3.5 text-[13px]',
                  m.internal
                    ? 'border-[var(--ds-warning-border)] bg-[var(--ds-warning-bg)]/55'
                    : m.from === 'Author'
                      ? 'border-[var(--ds-border)] bg-[var(--ds-surface)]'
                      : 'border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)]',
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <strong className="text-[12px] text-[var(--ds-text)]">
                      {m.internal
                        ? 'Private staff note'
                        : m.from === 'Author'
                          ? authorName
                          : 'Astralink support'}
                    </strong>
                    {m.internal && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--ds-warning-text)]">
                        <Lock className="size-3" /> Internal only
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] tabular-nums text-[var(--ds-text-muted)]">
                    {new Date(m.at).toLocaleString()}
                  </span>
                </div>
                <p className="mt-1.5 whitespace-pre-wrap leading-relaxed text-[var(--ds-text)]">
                  {m.text}
                </p>
              </article>
            ))}
          </div>
        </div>

        {/* Response / Preview Tabs */}
        <Tabs
          value={mode}
          onValueChange={(val) => {
            if (saving) return;
            setMode(val as 'reply' | 'note' | 'author' | 'preview');
            setStatus('');
            setPriority(t.priority);
            setError('');
            setSuccess('');
          }}
          variant="segmented"
          items={[
            { value: 'reply', label: 'Public reply', content: renderComposeArea('reply') },
            { value: 'note', label: 'Internal note', content: renderComposeArea('note') },
            ...(preview ? [{
              value: 'author',
              label: 'Simulate author reply',
              content: renderComposeArea('author'),
            }] : []),
            {
              value: 'preview',
              label: 'Author view',
              count: authorView?.messages.length ?? 0,
              content: (
                <div className="space-y-3">
                  <p className="text-[12px] text-[var(--ds-text-muted)]">
                    Only author-visible messages appear below. Private staff notes are excluded.
                  </p>
                  <div className="space-y-2.5">
                    {authorView?.messages.map((m) => (
                      <article
                        key={m.id}
                        className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-3.5 text-[13px]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <strong className="text-[12px] text-[var(--ds-text)]">
                            {m.from === 'Author' ? 'You' : 'Astralink support'}
                          </strong>
                          <span className="text-[11px] tabular-nums text-[var(--ds-text-muted)]">
                            {new Date(m.at).toLocaleString()}
                          </span>
                        </div>
                        <p className="mt-1.5 whitespace-pre-wrap leading-relaxed text-[var(--ds-text)]">
                          {m.text}
                        </p>
                      </article>
                    ))}
                  </div>
                </div>
              ),
            },
          ]}
        />

        {error && (
          <p
            role="alert"
            className="rounded-[var(--radius-control)] border border-[var(--ds-danger-border)] bg-[var(--ds-danger-bg)] px-3.5 py-2.5 text-[12px] font-medium text-[var(--ds-danger-text)]"
          >
            {error}
          </p>
        )}
        {success && (
          <div role="status">
            <Status tone="success" label={success} inline />
          </div>
        )}

        {/* Activity Timeline behind Disclosure */}
        <Section
          title={`Ticket activity (${t.events.length})`}
          description="Chronological log of status, priority, and reply updates."
          collapsible
          defaultOpen={false}
        >
          <ol className="divide-y divide-[var(--ds-border-subtle)]">
            {[...t.events].reverse().map((e) => (
              <li key={e.revision} className="flex flex-wrap items-baseline justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
                <strong className="text-[13px] text-[var(--ds-text)]">{e.action}</strong>
                <span className="text-[11px] tabular-nums text-[var(--ds-text-muted)]">
                  {new Date(e.at).toLocaleString()} · Revision {e.revision}
                </span>
              </li>
            ))}
          </ol>
        </Section>
      </div>
    </Section>
  );
}

export default function SupportWorkspace(props: Props) {
  const { state, projects, authors, onChange, selected, navigate } = props;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [sortBy, setSortBy] = useState<SortKey>('priority_recent');
  const [page, setPage] = useState(1);

  const [authorId, setAuthor] = useState('');
  const [projectId, setProject] = useState('');
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState<Category>('General assistance');
  const [priority, setPriority] = useState<Priority>('normal');
  const [source, setSource] = useState<Ticket['source']>('manual_demo');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const totals = supportTotals(state);
  const t = state.find((x) => x.id === selected);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matched = state.filter(
      (ticket) =>
        (!q ||
          [
            ticket.id,
            ticket.subject,
            ticket.category,
            authors.find((a) => a.id === ticket.authorId)?.name ?? '',
          ].some((v) => v.toLowerCase().includes(q))) &&
        (filter === 'all' || (filter === 'action' ? actionRequired(ticket) : filter === ticket.state)) &&
        (priorityFilter === 'all' || priorityFilter === ticket.priority),
    );

    return [...matched].sort((a, b) => {
      if (sortBy === 'subject') return a.subject.localeCompare(b.subject);
      if (sortBy === 'recent') return b.updatedAt.localeCompare(a.updatedAt);
      if (sortBy === 'oldest') return a.updatedAt.localeCompare(b.updatedAt);
      return (
        Number(b.priority === 'high') - Number(a.priority === 'high') ||
        b.updatedAt.localeCompare(a.updatedAt)
      );
    });
  }, [state, authors, query, filter, priorityFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginated = list.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const [saving, setSaving] = useState(false);
  async function create(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const next = createTicket(
        state,
        authors,
        projects,
        {
          authorId,
          projectId: projectId || null,
          subject,
          category,
          priority,
          message,
          source,
        },
        now(),
      );
      await onChange(next);
      setOpen(false);
      setSubject('');
      setMessage('');
      setQuery('');
      setFilter('all');
      setPriorityFilter('all');
      navigate(next.at(-1)!.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create ticket.');
    } finally {
      setSaving(false);
    }
  }

  const columns: TableColumn<Ticket>[] = [
    {
      key: 'ticket',
      header: 'Ticket',
      render: (ticket) => (
        <button
          type="button"
          className="group flex flex-col items-start text-left focus-visible:outline-none focus-visible:underline"
          onClick={() => navigate(ticket.id)}
        >
          <span className="font-semibold text-[var(--ds-navy)] group-hover:underline">
            {ticket.subject}
          </span>
          <span className="mt-0.5 text-[12px] text-[var(--ds-text-muted)]">{ticket.id}</span>
        </button>
      ),
    },
    {
      key: 'author',
      header: 'Author / Category',
      render: (ticket) => (
        <div>
          <div className="text-[13px] text-[var(--ds-text)]">
            {authors.find((a) => a.id === ticket.authorId)?.name ?? ticket.authorId}
          </div>
          <div className="text-[12px] text-[var(--ds-text-muted)]">{ticket.category}</div>
        </div>
      ),
    },
    {
      key: 'priority',
      header: 'Priority',
      render: (ticket) => (
        <Status
          tone={ticket.priority === 'high' ? 'warning' : 'neutral'}
          label={ticket.priority === 'high' ? 'High' : 'Normal'}
        />
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (ticket) => <Status tone={ticketStatusTone(ticket)} label={states[ticket.state]} />,
    },
    {
      key: 'updated',
      header: 'Updated',
      numeric: true,
      render: (ticket) => new Date(ticket.updatedAt).toLocaleDateString(),
    },
    {
      key: 'open',
      header: 'Action',
      align: 'right',
      render: (ticket) => (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          aria-label={`Open ${ticket.id}`}
          trailingIcon={<ChevronRight className="size-3.5" />}
          onClick={() => navigate(ticket.id)}
        >
          Open
        </Button>
      ),
    },
  ];

  const authorProjects = projects.filter((p) => p.authorId === authorId);

  return (
    <div className="space-y-5">
      {/* Quiet Summary Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: 'Active tickets', value: totals.active },
          { label: 'Needs action', value: totals.needsReply },
          { label: 'Awaiting author', value: totals.waiting },
          { label: 'Resolved / closed', value: totals.resolved },
        ].map((metric) => (
          <div
            key={metric.label}
            className="rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-4 py-3.5"
          >
            <div className="text-[12px] font-medium text-[var(--ds-text-muted)]">
              {metric.label}
            </div>
            <div className="mt-1 text-[22px] font-bold tracking-[-0.02em] tabular-nums text-[var(--ds-text)]">
              {metric.value}
            </div>
          </div>
        ))}
      </div>

      {/* Support Inbox Section */}
      <Section
        title="Author support inbox"
        description="High-priority requests surface first. External email/WhatsApp dispatch is not automated here — replies sync directly with the Author Portal."
        icon={<Headphones className="size-5" aria-hidden="true" />}
        action={
          <Button
            type="button"
            variant="primary"
            size="sm"
            leadingIcon={<Plus className="size-4" />}
            onClick={() => {
              setOpen((v) => !v);
              setError('');
            }}
          >
            {open ? 'Hide form' : 'New ticket'}
          </Button>
        }
      >
        <div className="space-y-4">
          {open && (
            <form
              className="space-y-4 rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] p-4"
              onSubmit={create}
            >
              <fieldset disabled={saving} className="space-y-4 min-w-0">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <Select
                  label="Author"
                  required
                  placeholder="Select author"
                  value={authorId}
                  onValueChange={(v) => {
                    setAuthor(v);
                    setProject('');
                  }}
                  options={authors.map((a) => ({ value: a.id, label: a.name }))}
                />
                <Select
                  label="Project (optional)"
                  value={projectId}
                  onValueChange={setProject}
                  options={[
                    { value: '', label: 'General request' },
                    ...authorProjects.map((p) => ({ value: p.id, label: p.title })),
                  ]}
                />
                <Select
                  label="Category"
                  value={category}
                  onValueChange={(v) => setCategory(v as Category)}
                  options={categories.map((c) => ({ value: c, label: c }))}
                />
                <Input
                  label="Subject"
                  required
                  maxLength={180}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Short summary of the request"
                  wrapperClassName="sm:col-span-2 lg:col-span-1"
                />
                <Select
                  label="Priority"
                  value={priority}
                  onValueChange={(v) => setPriority(v as Priority)}
                  options={[
                    { value: 'normal', label: 'Normal' },
                    { value: 'high', label: 'High' },
                  ]}
                />
                <Select
                  label="Intake source"
                  value={source}
                  onValueChange={(v) => setSource(v as Ticket['source'])}
                  options={[
                    { value: 'manual_demo', label: 'Manual intake (phone / WhatsApp / email)' },
                    { value: 'portal_demo', label: 'Author Portal request' },
                  ]}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-[12px] font-semibold text-[var(--ds-slate)]">
                  Author request details <span className="text-[var(--ds-copper)]">*</span>
                </label>
                <textarea
                  rows={3}
                  required
                  maxLength={4000}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Capture the author's message or question..."
                  className={textareaClass}
                />
              </div>

              {error && (
                <p role="alert" className="text-[12px] font-medium text-[var(--ds-danger-text)]">
                  {error}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <Button type="submit" variant="primary" size="sm">
                  Create ticket
                </Button>
                <Button type="button" variant="secondary" size="sm" onClick={() => setOpen(false)}>
                  Close
                </Button>
              </div>
              </fieldset>
            </form>
          )}

          {/* Filters + Sort */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1fr)_170px_150px_190px]">
            <Input
              aria-label="Search tickets"
              placeholder="Search author, subject, category or ticket ID"
              leadingIcon={<Search className="size-4" />}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
            />
            <Select
              aria-label="Filter ticket status"
              value={filter}
              onValueChange={(v) => {
                setFilter(v);
                setPage(1);
              }}
              options={[
                { value: 'all', label: 'All statuses' },
                { value: 'action', label: 'Needs action' },
                ...Object.entries(states).map(([k, v]) => ({ value: k, label: v })),
              ]}
            />
            <Select
              aria-label="Filter ticket priority"
              value={priorityFilter}
              onValueChange={(v) => {
                setPriorityFilter(v);
                setPage(1);
              }}
              options={[
                { value: 'all', label: 'All priorities' },
                { value: 'high', label: 'High priority' },
                { value: 'normal', label: 'Normal priority' },
              ]}
            />
            <Select
              aria-label="Sort tickets"
              value={sortBy}
              onValueChange={(v) => setSortBy(v as SortKey)}
              options={[
                { value: 'priority_recent', label: 'Sort: High priority first' },
                { value: 'recent', label: 'Sort: Recently updated' },
                { value: 'oldest', label: 'Sort: Oldest first' },
                { value: 'subject', label: 'Sort: Subject (A–Z)' },
              ]}
            />
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block">
            <Table
              columns={columns}
              rows={paginated}
              rowKey={(ticket) => ticket.id}
              caption="Author support tickets"
              emptyTitle="No matching support tickets"
              emptyDescription="Clear your filters or log a new support ticket above."
            />
          </div>

          {/* Narrow-Screen Compact List */}
          <div className="space-y-2.5 md:hidden">
            {paginated.length === 0 ? (
              <EmptyState
                title="No matching support tickets"
                description="Clear your filters or log a new support ticket above."
              />
            ) : (
              paginated.map((ticket) => (
                <div
                  key={ticket.id}
                  className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-4 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[14px] font-semibold text-[var(--ds-text)]">
                        {ticket.subject}
                      </div>
                      <div className="text-[12px] text-[var(--ds-text-muted)]">
                        {authors.find((a) => a.id === ticket.authorId)?.name ?? ticket.authorId} ·{' '}
                        {ticket.category}
                      </div>
                    </div>
                    <Status tone={ticketStatusTone(ticket)} label={states[ticket.state]} />
                  </div>
                  <div className="flex items-center justify-between text-[12px] text-[var(--ds-text-muted)]">
                    <span>{ticket.priority === 'high' ? 'High priority' : 'Normal priority'}</span>
                    <span className="tabular-nums">
                      {new Date(ticket.updatedAt).toLocaleDateString()}
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    trailingIcon={<ChevronRight className="size-3.5" />}
                    onClick={() => navigate(ticket.id)}
                  >
                    Open conversation
                  </Button>
                </div>
              ))
            )}
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-[var(--ds-border-subtle)] pt-3 text-[12px] text-[var(--ds-text-muted)]">
              <span className="tabular-nums">
                Showing {(safePage - 1) * PAGE_SIZE + 1}–
                {Math.min(safePage * PAGE_SIZE, list.length)} of {list.length}
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={safePage <= 1}
                  leadingIcon={<ChevronLeft className="size-3.5" />}
                  onClick={() => setPage((curr) => Math.max(1, curr - 1))}
                >
                  Previous
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={safePage >= totalPages}
                  trailingIcon={<ChevronRight className="size-3.5" />}
                  onClick={() => setPage((curr) => Math.min(totalPages, curr + 1))}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </div>
      </Section>

      {t && <Detail key={t.id} {...props} ticket={t} />}

      {selected && !t && (
        <EmptyState
          title="Support ticket not found"
          description="Select an active or resolved ticket from the inbox above."
          action={
            <Button variant="secondary" size="sm" onClick={() => navigate('')}>
              Back to support
            </Button>
          }
        />
      )}
    </div>
  );
}
