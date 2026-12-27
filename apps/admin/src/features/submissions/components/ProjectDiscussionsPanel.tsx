import { useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  CheckCheck,
  ExternalLink,
  Globe,
  Link2,
  Lock,
  MessageSquare,
  Paperclip,
  Send,
} from 'lucide-react';
import { Button, EmptyState, Input, Section, Select, Status } from '../../../design-system';
import type { Project } from '../../projects/projectModel';
import type { Author } from '../../authors/crmModel';
import { markProjectMessagesRead, postProjectMessage } from '../submissionsStore';
import type {
  AuthorSubmissionsState,
  DiscussionChannel,
  MessageVisibility,
} from '../types';
import { formatFileSize, validateAuthorUploadFile, validateExternalHttpsLink } from '../validation';

interface Props {
  project: Project;
  author: Author | undefined;
  submissions: AuthorSubmissionsState;
  active: boolean;
  previewMode?: boolean;
  onUpdate: (next: AuthorSubmissionsState) => void;
}

const channelLabels: Record<DiscussionChannel, string> = {
  manuscript: 'Manuscript',
  cover_design: 'Cover design',
  clarification: 'Clarification',
  revision_feedback: 'Revision feedback',
  general: 'General',
};

export default function ProjectDiscussionsPanel({
  project,
  author,
  submissions,
  active,
  previewMode = true,
  onUpdate,
}: Props) {
  const canMutate = active && previewMode;
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [channelFilter, setChannelFilter] = useState<'all' | DiscussionChannel>('all');
  const [visibilityFilter, setVisibilityFilter] = useState<'all' | MessageVisibility>('all');

  const [composeChannel, setComposeChannel] = useState<DiscussionChannel>('manuscript');
  const [composeVisibility, setComposeVisibility] = useState<MessageVisibility>('author_visible');
  const [senderName, setSenderName] = useState('Editorial Coordinator');
  const [body, setBody] = useState('');
  const [extUrl, setExtUrl] = useState('');
  const [extLabel, setExtLabel] = useState('');
  const [attachment, setAttachment] = useState<{ fileName: string; sizeBytes: number } | null>(
    null,
  );
  const [error, setError] = useState('');

  const projectMessages = useMemo(
    () =>
      submissions.discussions
        .filter((m) => m.projectId === project.id)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    [submissions.discussions, project.id],
  );

  const unreadCount = projectMessages.filter((m) => m.unreadByAdmin).length;

  const filteredMessages = useMemo(
    () =>
      projectMessages.filter(
        (m) =>
          (channelFilter === 'all' || m.channel === channelFilter) &&
          (visibilityFilter === 'all' || m.visibility === visibilityFilter),
      ),
    [projectMessages, channelFilter, visibilityFilter],
  );

  function handlePickAttachment(file: File) {
    if (!canMutate) return;
    setError('');
    const msCheck = validateAuthorUploadFile(file.name, file.size, 'manuscript');
    const refCheck = validateAuthorUploadFile(file.name, file.size, 'cover_reference');
    if (!msCheck.valid && !refCheck.valid) {
      setError(msCheck.error ?? refCheck.error ?? 'File rejected (max 20 MB).');
      return;
    }
    setAttachment({ fileName: file.name, sizeBytes: file.size });
  }

  function handlePost(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!canMutate) {
      setError('Preview only — live project threads require backend sync.');
      return;
    }

    if (extUrl.trim()) {
      const check = validateExternalHttpsLink(extUrl);
      if (!check.valid) {
        setError(check.error ?? 'Invalid external HTTPS link.');
        return;
      }
    }

    try {
      const result = postProjectMessage(
        submissions,
        {
          projectId: project.id,
          authorId: project.authorId,
          channel: composeChannel,
          visibility: composeVisibility,
          senderRole: 'admin_team',
          senderName,
          body,
          externalLinkUrl: extUrl.trim() || undefined,
          externalLinkLabel: extLabel.trim() || undefined,
          attachment,
        },
        new Date().toISOString(),
      );
      onUpdate(result.submissions);
      setBody('');
      setExtUrl('');
      setExtLabel('');
      setAttachment(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to post message.');
    }
  }

  return (
    <div className="space-y-4">
      <Section
        title="Project discussions"
        description={`${project.title} · ${author?.name ?? project.authorId}. Internal notes stay hidden from authors.`}
        icon={<MessageSquare className="size-4" aria-hidden="true" />}
        action={
          unreadCount > 0 ? (
            <Button
              size="sm"
              variant="secondary"
              disabled={!canMutate}
              leadingIcon={<CheckCheck className="size-3.5" />}
              onClick={() => {
                if (!canMutate) return;
                onUpdate(markProjectMessagesRead(submissions, project.id));
              }}
            >
              Mark {unreadCount} read
            </Button>
          ) : (
            <Status inline tone="success" label="All read" />
          )
        }
      >
        <div className="space-y-4">
          {!previewMode && (
            <p role="status" className="text-[13px] text-[var(--ds-text-muted)]">
              Preview only — live project threads require backend sync.
            </p>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Select
              label="Topic"
              value={channelFilter}
              onValueChange={(v) => setChannelFilter(v as 'all' | DiscussionChannel)}
              options={[
                { value: 'all', label: 'All topics' },
                ...Object.entries(channelLabels).map(([k, v]) => ({ value: k, label: v })),
              ]}
            />
            <Select
              label="Visibility"
              value={visibilityFilter}
              onValueChange={(v) => setVisibilityFilter(v as 'all' | MessageVisibility)}
              options={[
                { value: 'all', label: 'All messages' },
                { value: 'author_visible', label: 'Author visible' },
                { value: 'internal_only', label: 'Internal only' },
              ]}
            />
          </div>

          {filteredMessages.length === 0 ? (
            <EmptyState
              title="No messages"
              description="Post an author-visible reply or a private internal note below."
            />
          ) : (
            <div className="space-y-3">
              {filteredMessages.map((msg) => {
                const isInternal = msg.visibility === 'internal_only';
                return (
                  <article
                    key={msg.id}
                    className={
                      'rounded-[var(--radius-control-lg)] border p-4 space-y-2 ' +
                      (isInternal
                        ? 'border-[var(--ds-warning-border)] bg-[var(--ds-warning-bg)]/45'
                        : 'border-[var(--ds-border)] bg-[var(--ds-surface)]')
                    }
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-[12px]">
                        <strong className="text-[13px] text-[var(--ds-text)]">
                          {msg.senderName}
                        </strong>
                        <span className="text-[var(--ds-text-muted)]">
                          · {channelLabels[msg.channel]}
                        </span>
                        {isInternal ? (
                          <span className="inline-flex items-center gap-1 font-medium text-[var(--ds-warning-text)]">
                            <Lock className="size-3" /> Internal
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-medium text-[var(--ds-navy)]">
                            <Globe className="size-3" /> Author visible
                          </span>
                        )}
                        {msg.unreadByAdmin && <Status inline tone="danger" label="Unread" />}
                      </div>
                      <time className="text-[11px] tabular-nums text-[var(--ds-text-muted)]">
                        {new Date(msg.createdAt).toLocaleDateString()}
                      </time>
                    </div>

                    <p className="text-[13px] leading-relaxed text-[var(--ds-text)] whitespace-pre-wrap">
                      {msg.body}
                    </p>

                    {msg.references.length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {msg.references.map((ref) =>
                          ref.kind === 'external_link' && ref.url ? (
                            <a
                              key={ref.id}
                              href={ref.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--ds-navy)] hover:bg-[var(--ds-surface-hover)]"
                            >
                              <Link2 className="size-3" />
                              <span>{ref.label}</span>
                              <ExternalLink className="size-3" />
                            </a>
                          ) : (
                            <span
                              key={ref.id}
                              className="inline-flex items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] px-2.5 py-1 text-[11px] font-medium text-[var(--ds-slate)]"
                            >
                              <Paperclip className="size-3" />
                              <span>{ref.label}</span>
                              {ref.sizeBytes !== null && (
                                <span className="tabular-nums text-[var(--ds-text-muted)]">
                                  ({formatFileSize(ref.sizeBytes)})
                                </span>
                              )}
                            </span>
                          ),
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}

          {active && (
            <form
              onSubmit={handlePost}
              className="space-y-3.5 rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={!canMutate}
                    variant={composeVisibility === 'author_visible' ? 'primary' : 'secondary'}
                    leadingIcon={<Globe className="size-3.5" />}
                    onClick={() => setComposeVisibility('author_visible')}
                  >
                    Author visible
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={!canMutate}
                    variant={composeVisibility === 'internal_only' ? 'primary' : 'secondary'}
                    leadingIcon={<Lock className="size-3.5" />}
                    onClick={() => setComposeVisibility('internal_only')}
                  >
                    Internal only
                  </Button>
                </div>
                <span className="text-[11px] text-[var(--ds-text-muted)]">
                  {composeVisibility === 'internal_only'
                    ? 'Private — excluded from author views.'
                    : 'Visible to author.'}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Select
                  label="Topic"
                  disabled={!canMutate}
                  value={composeChannel}
                  onValueChange={(v) => setComposeChannel(v as DiscussionChannel)}
                  options={Object.entries(channelLabels).map(([k, v]) => ({ value: k, label: v }))}
                />
                <Input
                  label="Posted by"
                  required
                  disabled={!canMutate}
                  value={senderName}
                  onChange={(e) => setSenderName(e.target.value)}
                />
              </div>

              <div>
                <label className="mb-1 block text-[12px] font-semibold text-[var(--ds-slate)]">
                  {composeVisibility === 'internal_only' ? 'Internal note *' : 'Message *'}
                </label>
                <textarea
                  required
                  rows={3}
                  disabled={!canMutate}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder={
                    composeVisibility === 'internal_only'
                      ? 'Internal coordination note...'
                      : 'Write revision feedback or update...'
                  }
                  className="w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 py-2 text-[13px] text-[var(--ds-text)] focus:border-[var(--ds-navy)] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Input
                  label="External HTTPS link"
                  type="url"
                  disabled={!canMutate}
                  placeholder="https://drive.google.com/..."
                  value={extUrl}
                  onChange={(e) => setExtUrl(e.target.value)}
                />
                <Input
                  label="Link label"
                  disabled={!canMutate}
                  placeholder="Style guide"
                  value={extLabel}
                  onChange={(e) => setExtLabel(e.target.value)}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    disabled={!canMutate}
                    accept=".docx,.pdf,.txt,.jpg,.jpeg,.png,.webp"
                    className="sr-only"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handlePickAttachment(f);
                      e.target.value = '';
                    }}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={!canMutate}
                    leadingIcon={<Paperclip className="size-3.5" />}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    Attach file (≤ 20 MB)
                  </Button>
                  {attachment && (
                    <span className="text-[12px] text-[var(--ds-slate)]">
                      {attachment.fileName} ({formatFileSize(attachment.sizeBytes)})
                    </span>
                  )}
                </div>

                <Button
                  type="submit"
                  variant="primary"
                  disabled={!canMutate}
                  leadingIcon={<Send className="size-4" />}
                >
                  {composeVisibility === 'internal_only' ? 'Save note' : 'Send'}
                </Button>
              </div>

              {error && (
                <p role="alert" className="text-[12px] font-medium text-[var(--ds-danger-text)]">
                  {error}
                </p>
              )}
            </form>
          )}
        </div>
      </Section>
    </div>
  );
}
