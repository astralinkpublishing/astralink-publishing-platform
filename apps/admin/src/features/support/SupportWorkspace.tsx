import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  Headphones,
  Info,
  Lock,
  Mail,
  MessageCircle,
  MessageSquare,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Send,
} from 'lucide-react';
import {
  actionRequired,
  categories,
  createTicket,
  states,
  updateTicket,
} from './supportModel';
import type { Category, Priority, State, SupportState, Ticket } from './supportModel';
import type { Author } from '../authors/crmModel';
import type { ProjectState } from '../projects/projectModel';
import type {
  AdminSupportTicket,
  PublishingOperationsAdapter,
} from '../../backend/publishingOperations';
import {
  Button,
  Dialog,
  EmptyState,
  Input,
  Select,
  Status,
} from '@/design-system';
import type { StatusTone } from '@/design-system';
import { cn } from '@/lib/utils';

type Props = {
  state: SupportState;
  projects: ProjectState;
  authors: Author[];
  preview?: boolean;
  publishingApi?: PublishingOperationsAdapter;
  onChange: (s: SupportState) => void | Promise<void>;
  onSyncTickets?: (s: SupportState) => void;
  selected: string;
  navigate: (id: string) => void;
};

type QueueTab = 'needs_reply' | 'awaiting_author' | 'resolved';

const QUEUE_SLUGS = new Set([
  '',
  'inbox',
  'needs-reply',
  'awaiting-author',
  'resolved',
  'assigned-to-me',
  'escalations',
  'saved-replies',
  'help-centre',
]);

function resolveQueueFromSlug(slug: string): QueueTab {
  if (slug === 'awaiting-author') return 'awaiting_author';
  if (slug === 'resolved') return 'resolved';
  return 'needs_reply';
}

function classifyTicketQueue(t: Ticket): QueueTab {
  if (t.state === 'resolved' || t.state === 'closed') return 'resolved';
  if (t.state === 'awaiting_author') return 'awaiting_author';
  return 'needs_reply';
}

function ticketStatusTone(t: Ticket): StatusTone {
  if (t.state === 'resolved' || t.state === 'closed') return 'success';
  if (actionRequired(t)) return 'warning';
  return 'info';
}

function InfoTip({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-flex items-center">
      <button
        type="button"
        aria-label="Details"
        onClick={() => setOpen((v) => !v)}
        className="grid size-5 place-items-center rounded-full text-[#475569] transition hover:bg-white/90 hover:text-[#0A2A66]"
      >
        <Info className="size-3.5" />
      </button>
      {open && (
        <span className="absolute left-0 top-7 z-30 w-72 rounded-xl border border-[#CBD5E1] bg-white p-3 text-xs font-normal leading-relaxed text-[#334155] shadow-lg">
          {text}
        </span>
      )}
    </span>
  );
}

export default function SupportWorkspace({
  state,
  projects,
  authors,
  preview = false,
  publishingApi,
  onChange,
  onSyncTickets,
  selected,
  navigate,
}: Props) {
  const connectedApi = !preview && Boolean(publishingApi?.configured);

  const [remoteTickets, setRemoteTickets] = useState<AdminSupportTicket[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [apiError, setApiError] = useState('');
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  const [createOpen, setCreateOpen] = useState(false);
  const [newAuthorId, setNewAuthorId] = useState('');
  const [newProjectId, setNewProjectId] = useState('');
  const [newSubject, setNewSubject] = useState('');
  const [newCategory, setNewCategory] = useState<Category>('Publishing progress');
  const [newPriority, setNewPriority] = useState<Priority>('normal');
  const [newMessage, setNewMessage] = useState('');
  const [newInternal, setNewInternal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  const [replyMode, setReplyMode] = useState<'public' | 'internal'>('public');
  const [replyText, setReplyText] = useState('');
  const [replyPriority, setReplyPriority] = useState<Priority>('normal');
  const [replyBusy, setReplyBusy] = useState(false);
  const [replyNotice, setReplyNotice] = useState('');
  const [replyError, setReplyError] = useState('');

  const loadTickets = useCallback(async () => {
    if (!connectedApi || !publishingApi) return;
    setLoading(true);
    setApiError('');
    try {
      const res = await publishingApi.listAdminSupportTickets();
      setRemoteTickets(res.items);
      onSyncTickets?.(res.items as unknown as SupportState);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Unable to load support conversations.');
    } finally {
      setLoading(false);
    }
  }, [connectedApi, publishingApi, onSyncTickets]);

  useEffect(() => {
    if (!connectedApi) return;
    void loadTickets();
  }, [connectedApi, loadTickets]);

  const tickets: AdminSupportTicket[] = useMemo(
    () => (connectedApi && remoteTickets ? remoteTickets : (state as AdminSupportTicket[])),
    [connectedApi, remoteTickets, state],
  );

  const authorMap = useMemo(() => new Map(authors.map((a) => [a.id, a])), [authors]);
  const projectMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

  const isQueueRoute = QUEUE_SLUGS.has(selected);
  const activeQueue: QueueTab = resolveQueueFromSlug(selected);
  const activeTicket = !isQueueRoute
    ? tickets.find((t) => t.id === selected) ?? null
    : null;

  useEffect(() => {
    if (activeTicket) {
      setReplyPriority(activeTicket.priority);
      setReplyText('');
      setReplyError('');
      setReplyNotice('');
      setReplyMode('public');
    }
  }, [activeTicket?.id]);

  const counts = useMemo(
    () => ({
      needs_reply: tickets.filter((t) => classifyTicketQueue(t) === 'needs_reply').length,
      awaiting_author: tickets.filter((t) => classifyTicketQueue(t) === 'awaiting_author').length,
      resolved: tickets.filter((t) => classifyTicketQueue(t) === 'resolved').length,
    }),
    [tickets],
  );

  const visibleTickets = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tickets
      .filter((t) => {
        if (classifyTicketQueue(t) !== activeQueue) return false;
        if (categoryFilter !== 'all' && t.category !== categoryFilter) return false;
        if (!q) return true;
        const aName = t.authorName || authorMap.get(t.authorId)?.name || '';
        const pTitle = t.projectId ? projectMap.get(t.projectId)?.title || '' : '';
        return `${t.id} ${t.subject} ${t.authorId} ${aName} ${pTitle} ${t.category}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => {
        if (a.priority !== b.priority) return a.priority === 'high' ? -1 : 1;
        return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
      });
  }, [tickets, activeQueue, categoryFilter, query, authorMap, projectMap]);

  const authorProjectsForCreate = useMemo(
    () => projects.filter((p) => p.authorId === newAuthorId),
    [projects, newAuthorId],
  );

  function upsertLocalTicket(updated: AdminSupportTicket) {
    setRemoteTickets((prev) => {
      const base = prev ?? (state as AdminSupportTicket[]);
      const exists = base.some((t) => t.id === updated.id);
      const next = exists
        ? base.map((t) => (t.id === updated.id ? updated : t))
        : [updated, ...base];
      onSyncTickets?.(next as unknown as SupportState);
      return next;
    });
  }

  async function handleCreateTicket(e: FormEvent) {
    e.preventDefault();
    if (creating) return;
    setCreateError('');
    if (!newAuthorId) {
      setCreateError('Select an author.');
      return;
    }
    setCreating(true);
    try {
      if (connectedApi && publishingApi) {
        const res = await publishingApi.createAdminSupportTicket({
          authorId: newAuthorId,
          projectId: newProjectId || null,
          subject: newSubject.trim(),
          category: newCategory,
          priority: newPriority,
          message: newMessage.trim(),
          internal: newInternal,
        });
        upsertLocalTicket(res.ticket);
        setCreateOpen(false);
        setNewSubject('');
        setNewMessage('');
        setNewProjectId('');
        setNewInternal(false);
        navigate(res.ticket.id);
      } else {
        const next = createTicket(
          state,
          authors,
          projects,
          {
            authorId: newAuthorId,
            projectId: newProjectId || null,
            subject: newSubject,
            category: newCategory,
            priority: newPriority,
            message: newMessage,
            source: 'manual_demo',
          },
          new Date().toISOString(),
        );
        await onChange(next);
        const newest = next[next.length - 1];
        setCreateOpen(false);
        setNewSubject('');
        setNewMessage('');
        setNewProjectId('');
        if (newest) navigate(newest.id);
      }
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Unable to create support ticket.');
    } finally {
      setCreating(false);
    }
  }

  async function submitTicketUpdate(targetState?: State) {
    if (!activeTicket || replyBusy) return;
    setReplyError('');
    setReplyNotice('');
    const cleanText = replyText.trim();
    const isInternal = replyMode === 'internal';

    if (targetState === 'resolved' && isInternal) {
      setReplyError('Switch to Public Reply before marking the conversation resolved.');
      return;
    }

    setReplyBusy(true);
    try {
      if (connectedApi && publishingApi) {
        const res = await publishingApi.updateAdminSupportTicket(activeTicket.id, {
          expectedRevision: activeTicket.revision,
          ...(cleanText ? { text: cleanText, internal: isInternal } : {}),
          ...(targetState ? { state: targetState } : {}),
          priority: replyPriority,
        });
        upsertLocalTicket(res.ticket);
      } else {
        const next = updateTicket(
          state,
          activeTicket.id,
          activeTicket.revision,
          {
            text: cleanText || undefined,
            internal: isInternal,
            state: targetState,
            priority: replyPriority,
          },
          new Date().toISOString(),
        );
        await onChange(next);
      }
      setReplyText('');
      setReplyNotice(
        targetState === 'resolved'
          ? 'Reply sent and conversation marked resolved.'
          : isInternal
            ? 'Private staff note saved.'
            : 'Reply sent to Author Portal.',
      );
    } catch (err) {
      setReplyError(err instanceof Error ? err.message : 'Unable to update conversation.');
    } finally {
      setReplyBusy(false);
    }
  }

  // =========================================================================
  // SINGLE TICKET CONVERSATION STUDIO
  // =========================================================================
  if (activeTicket) {
    const linkedAuthor = authorMap.get(activeTicket.authorId);
    const authorName = activeTicket.authorName || linkedAuthor?.name || activeTicket.authorId;
    const authorEmail = activeTicket.authorEmail || linkedAuthor?.portalEmail || '';
    const rawPhone =
      activeTicket.authorPhone ||
      linkedAuthor?.whatsappNumber ||
      linkedAuthor?.mobileNumber ||
      '';
    const cleanPhone = rawPhone.replace(/[^+\d]/g, '');
    const whatsappPhone = cleanPhone.startsWith('+')
      ? cleanPhone.slice(1)
      : /^\d{10}$/.test(cleanPhone)
        ? `91${cleanPhone}`
        : '';
    const linkedProject = activeTicket.projectId
      ? projectMap.get(activeTicket.projectId)
      : undefined;
    const isClosed = activeTicket.state === 'closed';

    return (
      <div className="mx-auto max-w-4xl space-y-4 pb-8">
        <section className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#DCE4EF] bg-gradient-to-r from-[#EEF3FB] via-[#F5F8FD] to-white px-5 py-4">
            <div className="min-w-0 space-y-1.5">
              <button
                type="button"
                onClick={() => navigate('')}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#475569] hover:text-[#0A2A66] cursor-pointer"
              >
                <ArrowLeft className="size-3.5" />
                <span>All Conversations</span>
              </button>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-bold tracking-tight text-[#0F172A]">
                  {activeTicket.subject}
                </h1>
                <Status tone={ticketStatusTone(activeTicket)} label={states[activeTicket.state]} />
                {activeTicket.priority === 'high' && (
                  <Status tone="danger" label="High Priority" />
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#64748B]">
                <span className="font-mono font-semibold text-[#0A2A66]">{activeTicket.id}</span>
                <span>·</span>
                <span>{activeTicket.category}</span>
                <span>·</span>
                <a
                  href={`#/authors/${encodeURIComponent(activeTicket.authorId)}`}
                  className="inline-flex items-center gap-1 font-semibold text-[#0A2A66] hover:underline"
                >
                  {authorName} ({activeTicket.authorId})
                  <ExternalLink className="size-3" />
                </a>
                {activeTicket.projectId && (
                  <>
                    <span>·</span>
                    <a
                      href={`#/projects/${encodeURIComponent(activeTicket.projectId)}`}
                      className="inline-flex items-center gap-1 font-semibold text-[#0A2A66] hover:underline"
                    >
                      {linkedProject?.title || activeTicket.projectId}
                      <ExternalLink className="size-3" />
                    </a>
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {cleanPhone && (
                <a
                  href={`tel:${cleanPhone}`}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC]"
                >
                  <Phone className="size-3.5" /> Call
                </a>
              )}
              {whatsappPhone && (
                <a
                  href={`https://wa.me/${whatsappPhone}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC]"
                >
                  <MessageCircle className="size-3.5" /> WhatsApp
                </a>
              )}
              {authorEmail && (
                <a
                  href={`mailto:${encodeURIComponent(authorEmail)}`}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC]"
                >
                  <Mail className="size-3.5" /> Email
                </a>
              )}
            </div>
          </div>

          {replyNotice && (
            <div
              role="status"
              className="flex items-center gap-2 border-b border-[#BBF7D0] bg-[#ECFDF5] px-5 py-2.5 text-xs font-semibold text-[#166534]"
            >
              <CheckCircle2 className="size-4" />
              <span>{replyNotice}</span>
            </div>
          )}

          {/* Chat Thread */}
          <div className="max-h-[54vh] space-y-3 overflow-y-auto bg-[#F8FAFC] p-5">
            {activeTicket.messages.map((m) => {
              const isAuthor = m.from === 'Author';
              const isInternal = m.internal === true;
              return (
                <article
                  key={m.id}
                  className={cn(
                    'max-w-[88%] rounded-2xl border p-4 text-sm shadow-2xs',
                    isInternal
                      ? 'ml-auto border-[#FDE68A] bg-[#FFFBEB] text-[#78350F]'
                      : isAuthor
                        ? 'mr-auto border-[#DCE4EF] bg-white text-[#0F172A]'
                        : 'ml-auto border-[#C7D7F5] bg-[#EEF3FB] text-[#0F172A]',
                  )}
                >
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-bold">
                      {isInternal ? (
                        <>
                          <Lock className="size-3 text-[#B45309]" />
                          <span>Private Staff Note</span>
                        </>
                      ) : isAuthor ? (
                        <span>{authorName}</span>
                      ) : (
                        <span className="text-[#0A2A66]">Astralink Support</span>
                      )}
                    </span>
                    <span className="tabular-nums text-[11px] opacity-75">
                      {new Date(m.at).toLocaleString('en-IN')}
                    </span>
                  </div>
                  <p className="whitespace-pre-wrap break-words leading-relaxed">{m.text}</p>
                </article>
              );
            })}
          </div>

          {/* Reply & Status Action Composer */}
          <div className="border-t border-[#DCE4EF] bg-white p-5 space-y-3.5">
            {replyError && (
              <p
                role="alert"
                className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs font-semibold text-[#991B1B]"
              >
                {replyError}
              </p>
            )}

            {isClosed ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs font-medium text-[#64748B]">
                  This conversation is closed.
                </span>
                {connectedApi && (
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={replyBusy}
                    onClick={() => void submitTicketUpdate('in_progress')}
                  >
                    Reopen Conversation
                  </Button>
                )}
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="inline-flex rounded-xl bg-[#F1F5F9] p-1">
                    <button
                      type="button"
                      onClick={() => setReplyMode('public')}
                      className={cn(
                        'rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer',
                        replyMode === 'public'
                          ? 'bg-[#0A2A66] text-white shadow-xs'
                          : 'text-[#475569] hover:text-[#0F172A]',
                      )}
                    >
                      Public Reply (Visible on Author Portal)
                    </button>
                    <button
                      type="button"
                      onClick={() => setReplyMode('internal')}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer',
                        replyMode === 'internal'
                          ? 'bg-[#D97706] text-white shadow-xs'
                          : 'text-[#475569] hover:text-[#0F172A]',
                      )}
                    >
                      <Lock className="size-3" />
                      <span>Private Staff Note</span>
                    </button>
                  </div>

                  <div className="w-40">
                    <Select
                      aria-label="Ticket priority"
                      value={replyPriority}
                      onValueChange={(v) => setReplyPriority(v as Priority)}
                      options={[
                        { value: 'normal', label: 'Normal Priority' },
                        { value: 'high', label: 'High Priority' },
                      ]}
                    />
                  </div>
                </div>

                <textarea
                  rows={4}
                  maxLength={4000}
                  disabled={replyBusy}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder={
                    replyMode === 'internal'
                      ? 'Add an internal staff note (never shown to the author)…'
                      : 'Write your reply to the author…'
                  }
                  className={cn(
                    'w-full rounded-xl border p-3.5 text-sm leading-relaxed text-[#0F172A] focus:outline-none',
                    replyMode === 'internal'
                      ? 'border-[#FCD34D] bg-[#FFFBEB] focus:border-[#D97706]'
                      : 'border-[#CBD5E1] bg-white focus:border-[#0A2A66]',
                  )}
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {activeTicket.state === 'resolved' && (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          loading={replyBusy}
                          onClick={() => void submitTicketUpdate('in_progress')}
                        >
                          Reopen
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          loading={replyBusy}
                          onClick={() => void submitTicketUpdate('closed')}
                        >
                          Close Permanently
                        </Button>
                      </>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {replyMode === 'internal' ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="primary"
                        loading={replyBusy}
                        disabled={!replyText.trim() && replyPriority === activeTicket.priority}
                        onClick={() => void submitTicketUpdate()}
                      >
                        Save Private Note
                      </Button>
                    ) : (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          loading={replyBusy}
                          disabled={!replyText.trim()}
                          onClick={() => void submitTicketUpdate('awaiting_author')}
                        >
                          Send &amp; Await Author
                        </Button>
                        {activeTicket.state !== 'resolved' && (
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            loading={replyBusy}
                            disabled={!replyText.trim()}
                            leadingIcon={<CheckCircle2 className="size-3.5" />}
                            onClick={() => void submitTicketUpdate('resolved')}
                          >
                            Send &amp; Mark Resolved
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          variant="primary"
                          loading={replyBusy}
                          disabled={!replyText.trim() && replyPriority === activeTicket.priority}
                          leadingIcon={<Send className="size-3.5" />}
                          onClick={() =>
                            void submitTicketUpdate(
                              activeTicket.state === 'resolved' ? 'in_progress' : undefined,
                            )
                          }
                        >
                          Send Reply
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </section>
      </div>
    );
  }

  // =========================================================================
  // DIRECTORY VIEW: 3 FILLED-PILL TABS + CLEAN CONVERSATION LIST
  // =========================================================================
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#DCE4EF] bg-[#F1F5F9] p-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: 'needs_reply', slug: '', label: '1. Open / Needs Reply', count: counts.needs_reply },
              {
                key: 'awaiting_author',
                slug: 'awaiting-author',
                label: '2. Awaiting Author',
                count: counts.awaiting_author,
              },
              { key: 'resolved', slug: 'resolved', label: '3. Resolved', count: counts.resolved },
            ] as const
          ).map((tab) => {
            const isCurrent = activeQueue === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => navigate(tab.slug)}
                className={cn(
                  'inline-flex min-h-10 items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition cursor-pointer',
                  isCurrent
                    ? 'bg-[#0A2A66] text-white shadow-xs'
                    : 'text-[#334155] hover:bg-white',
                )}
              >
                <span>{tab.label}</span>
                <span
                  className={cn(
                    'rounded-full px-2 py-0.5 text-xs tabular-nums',
                    isCurrent ? 'bg-white/20 text-white' : 'bg-[#E2E8F0] text-[#475569]',
                  )}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          {connectedApi && (
            <Button
              size="sm"
              variant="ghost"
              loading={loading}
              leadingIcon={<RefreshCw className="size-3.5" />}
              onClick={() => void loadTickets()}
            >
              Refresh
            </Button>
          )}
          <Button
            size="sm"
            variant="primary"
            leadingIcon={<Plus className="size-4" />}
            disabled={authors.length === 0}
            onClick={() => {
              setNewAuthorId((cur) => cur || authors[0]?.id || '');
              setCreateError('');
              setCreateOpen(true);
            }}
          >
            New Ticket
          </Button>
        </div>
      </div>

      {apiError && (
        <p
          role="alert"
          className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs font-semibold text-[#991B1B]"
        >
          {apiError}
        </p>
      )}

      <section className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white">
              <Headphones className="size-4" />
            </span>
            <h2 className="text-sm font-semibold text-[#0F172A]">
              {activeQueue === 'needs_reply'
                ? 'Open Conversations Needing Reply'
                : activeQueue === 'awaiting_author'
                  ? 'Awaiting Author Reply'
                  : 'Resolved & Closed Conversations'}
            </h2>
            <InfoTip text="Synced live with Author Portal · Support. Public replies notify the author immediately; private staff notes stay strictly internal." />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2.5 border-b border-[#EEF2F6] bg-[#FAFBFD] px-5 py-3.5 sm:grid-cols-[minmax(0,1fr)_220px]">
          <Input
            aria-label="Search support tickets"
            placeholder="Search by subject, ticket ID (AST-SUP-001), author, or book…"
            leadingIcon={<Search className="size-3.5" />}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <Select
            aria-label="Filter by topic"
            value={categoryFilter}
            onValueChange={setCategoryFilter}
            options={[
              { value: 'all', label: 'All topics' },
              ...categories.map((c) => ({ value: c, label: c })),
            ]}
          />
        </div>

        {loading && tickets.length === 0 ? (
          <p className="p-6 text-sm text-[#64748B]" role="status">
            Loading support conversations…
          </p>
        ) : visibleTickets.length === 0 ? (
          <div className="p-8">
            <EmptyState
              icon={<MessageSquare className="size-4" />}
              title="No conversations in this queue"
              description="Author inquiries from the Author Portal and manual support threads appear here."
            />
          </div>
        ) : (
          <div className="divide-y divide-[#EEF2F6]">
            {visibleTickets.map((t) => {
              const aName = t.authorName || authorMap.get(t.authorId)?.name || t.authorId;
              const pTitle = t.projectId ? projectMap.get(t.projectId)?.title : null;
              const lastMsg = t.messages[t.messages.length - 1];
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => navigate(t.id)}
                  className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition hover:bg-[#F8FAFC] cursor-pointer"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-[#0A2A66]">
                        {t.id}
                      </span>
                      <span className="text-sm font-bold text-[#0F172A]">{t.subject}</span>
                      <Status tone={ticketStatusTone(t)} label={states[t.state]} />
                      {t.priority === 'high' && <Status tone="danger" label="High" />}
                    </div>
                    <p className="truncate text-xs text-[#64748B]">
                      <strong className="font-semibold text-[#334155]">{aName}</strong> ({t.authorId}) ·{' '}
                      {t.category}
                      {pTitle ? ` · ${pTitle}` : ''}
                    </p>
                    {lastMsg && (
                      <p className="truncate text-xs text-[#475569]">
                        {lastMsg.internal
                          ? '[Staff Note] '
                          : lastMsg.from === 'Author'
                            ? `${aName}: `
                            : 'Support: '}
                        {lastMsg.text}
                      </p>
                    )}
                  </div>

                  <div className="shrink-0 text-right space-y-1">
                    <div className="text-[11px] tabular-nums text-[#64748B]">
                      {t.updatedAt ? new Date(t.updatedAt).toLocaleDateString('en-IN') : ''}
                    </div>
                    <span className="inline-block rounded-lg border border-[#CBD5E1] bg-white px-3 py-1 text-xs font-semibold text-[#0A2A66]">
                      Open
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* NEW SUPPORT CONVERSATION DIALOG */}
      <Dialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        title="New Support Conversation"
        maxWidth="md"
      >
        <form onSubmit={(e) => void handleCreateTicket(e)} className="space-y-4">
          {createError && (
            <p role="alert" className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs font-semibold text-[#991B1B]">
              {createError}
            </p>
          )}

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <Select
              label="Author"
              value={newAuthorId}
              onValueChange={(val) => {
                setNewAuthorId(val);
                setNewProjectId('');
              }}
              options={authors.map((a) => ({
                value: a.id,
                label: `${a.name} · ${a.id}`,
              }))}
            />
            <Select
              label="Linked Book Project (Optional)"
              value={newProjectId || '__none__'}
              onValueChange={(val) => setNewProjectId(val === '__none__' ? '' : val)}
              options={[
                { value: '__none__', label: 'General inquiry' },
                ...authorProjectsForCreate.map((p) => ({
                  value: p.id,
                  label: `${p.title} · ${p.id}`,
                })),
              ]}
            />
            <Select
              label="Topic"
              value={newCategory}
              onValueChange={(val) => setNewCategory(val as Category)}
              options={categories.map((c) => ({ value: c, label: c }))}
            />
            <Select
              label="Priority"
              value={newPriority}
              onValueChange={(val) => setNewPriority(val as Priority)}
              options={[
                { value: 'normal', label: 'Normal' },
                { value: 'high', label: 'High Priority' },
              ]}
            />
          </div>

          <Input
            label="Subject"
            required
            maxLength={180}
            value={newSubject}
            onChange={(e) => setNewSubject(e.target.value)}
            placeholder="e.g. Formatted proof update or dispatch query"
          />

          <label className="block space-y-1.5 text-xs font-semibold text-[#334155]">
            <span>Message</span>
            <textarea
              required
              rows={4}
              maxLength={4000}
              value={newMessage}
              onChange={(e) => setNewMessage(e.target.value)}
              placeholder="Write message for the author (or check below for an internal-only thread)…"
              className="w-full rounded-xl border border-[#CBD5E1] bg-white p-3 text-sm font-normal text-[#0F172A] focus:border-[#0A2A66] focus:outline-none"
            />
          </label>

          {connectedApi && (
            <label className="flex items-center gap-2 text-xs font-medium text-[#475569]">
              <input
                type="checkbox"
                checked={newInternal}
                onChange={(e) => setNewInternal(e.target.checked)}
                className="size-4 accent-[#0A2A66]"
              />
              <span>Start as internal staff note (hidden from Author Portal until public reply)</span>
            </label>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={creating}
              disabled={!newAuthorId || !newSubject.trim() || !newMessage.trim()}
            >
              Create Conversation
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
