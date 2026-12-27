import { useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { Button, Input, Section, Select, Status } from '@/design-system';
import { stages } from './crmModel';
import type { Author } from './crmModel';
import { publishingApiUrl } from '../../backend/publishingOperations';
import type {
  AddCrmLeadConsultationInputV1,
  ConsultationChannelV1,
  ConvertLeadToAuthorInputV1,
  ConvertLeadToAuthorResultV1,
  CrmLeadDocumentV1,
  CrmLeadStageV1,
  LinkLeadPublishingRequestInputV1,
  UpdateCrmLeadInputV1,
} from '../../backend/contracts';

interface AgreementPlanOption {
  planId: string;
  planName: string;
  basePricePaise: number;
}

interface Props {
  lead: CrmLeadDocumentV1;
  authors: Author[];
  defaultActor: string;
  saving: boolean;
  onBack: () => void;
  onUpdateLead: (leadId: string, input: UpdateCrmLeadInputV1) => Promise<CrmLeadDocumentV1>;
  onAddConsultation: (
    leadId: string,
    input: AddCrmLeadConsultationInputV1,
  ) => Promise<CrmLeadDocumentV1>;
  onLinkPublishingRequest: (
    leadId: string,
    input: LinkLeadPublishingRequestInputV1,
  ) => Promise<CrmLeadDocumentV1>;
  onConvertLead: (
    leadId: string,
    input: ConvertLeadToAuthorInputV1,
  ) => Promise<ConvertLeadToAuthorResultV1>;
  getBearerToken?: () => Promise<string | null>;
  onOpenAuthor: (authorId: string) => void;
}

const CHANNELS: ConsultationChannelV1[] = [
  'Phone',
  'WhatsApp',
  'Video call',
  'Office visit',
  'Email',
];

export default function ConnectedLeadDetailPane({
  lead,
  authors,
  defaultActor,
  saving,
  onBack,
  onUpdateLead,
  onAddConsultation,
  onLinkPublishingRequest,
  onConvertLead,
  getBearerToken,
  onOpenAuthor,
}: Props) {
  const isOpen = lead.stage !== 'converted' && lead.stage !== 'closed';
  const [stage, setStage] = useState<Exclude<CrmLeadStageV1, 'converted'>>(
    lead.stage === 'converted' ? 'negotiation' : lead.stage,
  );
  const [coordinator, setCoordinator] = useState(lead.assignedCoordinatorName || defaultActor);
  const [followUpDate, setFollowUpDate] = useState(lead.followUpDate ?? '');
  const [internalNotes, setInternalNotes] = useState(lead.internalNotes ?? '');
  const [activityNote, setActivityNote] = useState('');

  const [channel, setChannel] = useState<ConsultationChannelV1>('Phone');
  const [consultSummary, setConsultSummary] = useState('');
  const [consultFollowUp, setConsultFollowUp] = useState(lead.followUpDate ?? '');

  const [requestIdInput, setRequestIdInput] = useState(lead.publishingRequestId ?? '');
  const [createReqOpen, setCreateReqOpen] = useState(false);
  const [planOptions, setPlanOptions] = useState<AgreementPlanOption[]>([]);
  const [plansLoading, setPlansLoading] = useState(false);
  const [createReqBusy, setCreateReqBusy] = useState(false);
  const [reqPlanId, setReqPlanId] = useState('');
  const [reqEmail, setReqEmail] = useState(lead.email ?? '');
  const [reqBookTitle, setReqBookTitle] = useState(
    lead.bookTitle.toLowerCase().startsWith('consultation') ? '' : lead.bookTitle,
  );

  const [existingAuthorId, setExistingAuthorId] = useState('');
  const [convertEmail, setConvertEmail] = useState(lead.email ?? '');
  const [convertRequestId, setConvertRequestId] = useState(lead.publishingRequestId ?? '');
  const [convertProjectId, setConvertProjectId] = useState('');
  const [authorizeProject, setAuthorizeProject] = useState(false);

  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await onUpdateLead(lead.id, {
        expectedRevision: lead.revision,
        stage,
        assignedCoordinatorName: coordinator.trim() || defaultActor,
        followUpDate: followUpDate || null,
        internalNotes,
        activityNote: activityNote.trim(),
        actorName: defaultActor,
      });
      setActivityNote('');
      setNotice('Enquiry updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update enquiry.');
    }
  }

  async function handleAddConsultation(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!consultSummary.trim()) {
      setError('Consultation summary is required.');
      return;
    }
    try {
      await onAddConsultation(lead.id, {
        expectedRevision: lead.revision,
        channel,
        summary: consultSummary.trim(),
        coordinator: coordinator.trim() || defaultActor,
        followUpDate: consultFollowUp || null,
      });
      setConsultSummary('');
      setNotice('Consultation recorded.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record consultation.');
    }
  }

  async function handleLinkRequest(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!requestIdInput.trim()) {
      setError('Publishing request ID is required.');
      return;
    }
    try {
      await onLinkPublishingRequest(lead.id, {
        expectedRevision: lead.revision,
        publishingRequestId: requestIdInput.trim(),
        actorName: defaultActor,
      });
      setConvertRequestId(requestIdInput.trim());
      setNotice('Publishing request linked.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to link publishing request.');
    }
  }

  async function openCreateRequest() {
    if (!getBearerToken) return;
    setCreateReqOpen((prev) => !prev);
    if (planOptions.length > 0 || plansLoading) return;
    setPlansLoading(true);
    setError('');
    try {
      const apiBaseUrl = publishingApiUrl();
      if (!apiBaseUrl) throw new Error('Publishing API is not configured.');
      const token = await getBearerToken();
      if (!token) throw new Error('Sign in again to load publishing plans.');
      const res = await fetch(`${apiBaseUrl.replace(/\/+$/, '')}/api/v1/agreement-plans`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = (await res.json().catch(() => null)) as {
        plans?: AgreementPlanOption[];
        error?: string;
      } | null;
      if (!res.ok || !Array.isArray(body?.plans)) {
        throw new Error(body?.error || 'Could not load publishing plans.');
      }
      setPlanOptions(body.plans);
      if (body.plans[0]?.planId) setReqPlanId(body.plans[0].planId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load publishing plans.');
    } finally {
      setPlansLoading(false);
    }
  }

  async function handleCreateRequestFromLead(e: FormEvent) {
    e.preventDefault();
    if (!getBearerToken) return;
    const cleanEmail = reqEmail.trim().toLowerCase();
    const cleanTitle = reqBookTitle.trim();
    if (!reqPlanId) {
      setError('Select a publishing plan first.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setError('Enter a valid author email address to create a publishing request.');
      return;
    }
    if (!cleanTitle) {
      setError('Enter a working book title to create a publishing request.');
      return;
    }
    setCreateReqBusy(true);
    setError('');
    setNotice('');
    try {
      const apiBaseUrl = publishingApiUrl();
      if (!apiBaseUrl) throw new Error('Publishing API is not configured.');
      const token = await getBearerToken();
      if (!token) throw new Error('Sign in again to create a publishing request.');
      const res = await fetch(`${apiBaseUrl.replace(/\/+$/, '')}/api/v1/publishing-requests`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': `lead-req-${lead.id}-${reqPlanId}`,
        },
        body: JSON.stringify({
          source: 'offline',
          planId: reqPlanId,
          authorName: lead.name,
          authorEmail: cleanEmail,
          authorPhone: lead.phone ?? '',
          bookTitle: cleanTitle,
          coordinatorName: coordinator.trim() || defaultActor,
          customRequirements: lead.internalNotes ?? '',
        }),
      });
      const body = (await res.json().catch(() => null)) as {
        request?: { id?: string };
        error?: string;
      } | null;
      const createdId = body?.request?.id;
      if (!res.ok || !createdId) {
        throw new Error(body?.error || 'Could not create publishing request.');
      }
      await onLinkPublishingRequest(lead.id, {
        expectedRevision: lead.revision,
        publishingRequestId: createdId,
        actorName: defaultActor,
      });
      setRequestIdInput(createdId);
      setConvertRequestId(createdId);
      setConvertEmail(cleanEmail);
      setCreateReqOpen(false);
      setNotice(`Publishing request ${createdId} created and linked.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create publishing request.');
    } finally {
      setCreateReqBusy(false);
    }
  }

  async function handleConvert() {
    setError('');
    setNotice('');
    try {
      const result = await onConvertLead(lead.id, {
        expectedRevision: lead.revision,
        existingAuthorId: existingAuthorId || null,
        email: convertEmail.trim() || undefined,
        publishingRequestId: convertRequestId.trim() || null,
        projectId: convertProjectId.trim() || null,
        authorizeProjectLink: authorizeProject,
        coordinatorName: coordinator.trim() || defaultActor,
        actorName: defaultActor,
      });
      setNotice(`Converted to author ${result.author.id}.`);
      onOpenAuthor(result.author.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to convert enquiry.');
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-5 shadow-[var(--shadow-xs)]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <Button
                size="sm"
                variant="ghost"
                leadingIcon={<ArrowLeft className="size-3.5" />}
                onClick={onBack}
                className="-ml-2 mb-1"
              >
                Back to enquiries
              </Button>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[12px] font-medium text-[var(--ds-text-muted)]">
                {lead.id} · Rev {lead.revision}
              </span>
              <Status tone={isOpen ? 'info' : 'neutral'} label={stages[lead.stage]} />
              {lead.publishingRequestId && (
                <Status tone="success" label={lead.publishingRequestId} />
              )}
            </div>
            <h2 className="text-[20px] font-bold tracking-[-0.02em] text-[var(--ds-text)]">
              {lead.name}
            </h2>
            <p className="text-[13px] text-[var(--ds-slate)]">
              {lead.bookTitle}
              {lead.email ? ` · ${lead.email}` : ''}
              {lead.phone ? ` · ${lead.phone}` : ''}
            </p>
          </div>
        </div>
      </div>

      {error && (
        <p className="text-[12px] font-medium text-[var(--ds-danger-text)]" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="text-[12px] font-medium text-[var(--ds-success-text)]" role="status">
          {notice}
        </p>
      )}

      {isOpen ? (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <Section title="Enquiry & assignment">
            <form onSubmit={(e) => void handleSave(e)} className="space-y-3">
              <Select
                label="Stage"
                value={stage}
                onValueChange={(v) => setStage(v as Exclude<CrmLeadStageV1, 'converted'>)}
                options={Object.entries(stages)
                  .filter(([id]) => id !== 'converted')
                  .map(([id, label]) => ({ value: id, label }))}
              />
              <Input
                label="Coordinator"
                value={coordinator}
                onChange={(e) => setCoordinator(e.target.value)}
              />
              <Input
                label="Follow-up date"
                type="date"
                value={followUpDate}
                onChange={(e) => setFollowUpDate(e.target.value)}
              />
              <label className="flex flex-col gap-1.5 text-[12px] font-semibold text-[var(--ds-slate)]">
                Internal notes
                <textarea
                  rows={2}
                  maxLength={2000}
                  value={internalNotes}
                  onChange={(e) => setInternalNotes(e.target.value)}
                  className="w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 py-2 text-[13px] font-normal text-[var(--ds-text)] focus-visible:border-[var(--ds-navy)] focus-visible:outline-none"
                />
              </label>
              <Input
                label="Activity note"
                value={activityNote}
                onChange={(e) => setActivityNote(e.target.value)}
                placeholder="Optional log entry"
              />
              <Button variant="primary" type="submit" disabled={saving}>
                Save changes
              </Button>
            </form>
          </Section>

          <div className="space-y-4">
            <Section title="Convert to author">
              <div className="space-y-3">
                <Select
                  label="Author profile"
                  value={existingAuthorId || '__new__'}
                  onValueChange={(v) => setExistingAuthorId(v === '__new__' ? '' : v)}
                  options={[
                    { value: '__new__', label: 'Create new author profile' },
                    ...authors.map((a) => ({ value: a.id, label: `${a.name} · ${a.id}` })),
                  ]}
                />
                <Input
                  label="Author email"
                  type="email"
                  value={convertEmail}
                  onChange={(e) => setConvertEmail(e.target.value)}
                />
                <Input
                  label="Publishing request ID"
                  placeholder="Optional"
                  value={convertRequestId}
                  onChange={(e) => setConvertRequestId(e.target.value)}
                />
                <Input
                  label="Authorized project ID"
                  placeholder="Optional"
                  value={convertProjectId}
                  onChange={(e) => setConvertProjectId(e.target.value)}
                />
                {convertProjectId.trim() && (
                  <label className="flex items-center gap-2 text-[12px] text-[var(--ds-slate)]">
                    <input
                      type="checkbox"
                      checked={authorizeProject}
                      onChange={(e) => setAuthorizeProject(e.target.checked)}
                    />
                    Confirm authorized project link
                  </label>
                )}
                <Button
                  variant="primary"
                  disabled={saving}
                  trailingIcon={<ArrowRight className="size-4" />}
                  onClick={() => void handleConvert()}
                >
                  Convert to author
                </Button>
              </div>
            </Section>

            <Section title="Link publishing request">
              <form onSubmit={(e) => void handleLinkRequest(e)} className="flex items-end gap-2">
                <Input
                  label="Request ID"
                  value={requestIdInput}
                  onChange={(e) => setRequestIdInput(e.target.value)}
                  placeholder="PUBREQ-..."
                  wrapperClassName="flex-1"
                />
                <Button type="submit" variant="secondary" disabled={saving || createReqBusy}>
                  Link
                </Button>
              </form>

              {!lead.publishingRequestId && isOpen && getBearerToken && (
                <div className="mt-3 border-t border-[var(--ds-border-subtle)] pt-3">
                  <Button
                    type="button"
                    size="sm"
                    variant={createReqOpen ? 'ghost' : 'secondary'}
                    disabled={saving || createReqBusy}
                    onClick={() => void openCreateRequest()}
                  >
                    {createReqOpen
                      ? 'Cancel new request'
                      : 'Create publishing request from enquiry'}
                  </Button>

                  {createReqOpen && (
                    <form
                      onSubmit={(e) => void handleCreateRequestFromLead(e)}
                      className="mt-3 space-y-3 rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface-muted)] p-3"
                    >
                      <Select
                        label="Publishing plan"
                        value={reqPlanId}
                        onValueChange={(v) => setReqPlanId(v)}
                        disabled={plansLoading || createReqBusy}
                        options={
                          planOptions.length > 0
                            ? planOptions.map((p) => ({
                                value: p.planId,
                                label: `${p.planName} · ₹${Math.round(p.basePricePaise / 100).toLocaleString('en-IN')}`,
                              }))
                            : [{ value: '', label: plansLoading ? 'Loading plans…' : 'No plans available' }]
                        }
                      />
                      <Input
                        label="Author email"
                        type="email"
                        required
                        value={reqEmail}
                        disabled={createReqBusy}
                        onChange={(e) => setReqEmail(e.target.value)}
                        placeholder="author@example.com"
                      />
                      <Input
                        label="Working book title"
                        required
                        value={reqBookTitle}
                        disabled={createReqBusy}
                        onChange={(e) => setReqBookTitle(e.target.value)}
                        placeholder="e.g. Echoes of Dawn"
                      />
                      <Button
                        type="submit"
                        variant="primary"
                        disabled={createReqBusy || plansLoading || !reqPlanId}
                      >
                        {createReqBusy ? 'Creating request…' : 'Create & link request'}
                      </Button>
                    </form>
                  )}
                </div>
              )}
            </Section>
          </div>

          <Section title="Log consultation">
            <form onSubmit={(e) => void handleAddConsultation(e)} className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Select
                  label="Channel"
                  value={channel}
                  onValueChange={(v) => setChannel(v as ConsultationChannelV1)}
                  options={CHANNELS.map((c) => ({ value: c, label: c }))}
                />
                <Input
                  label="Next follow-up"
                  type="date"
                  value={consultFollowUp}
                  onChange={(e) => setConsultFollowUp(e.target.value)}
                />
              </div>
              <label className="flex flex-col gap-1.5 text-[12px] font-semibold text-[var(--ds-slate)]">
                Summary
                <textarea
                  rows={2}
                  maxLength={1500}
                  value={consultSummary}
                  onChange={(e) => setConsultSummary(e.target.value)}
                  className="w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 py-2 text-[13px] font-normal text-[var(--ds-text)] focus-visible:border-[var(--ds-navy)] focus-visible:outline-none"
                />
              </label>
              <Button variant="secondary" type="submit" disabled={saving}>
                Add consultation
              </Button>
            </form>
          </Section>

          <Section title="Consultation history">
            {lead.consultations.length > 0 ? (
              <ol className="m-0 list-none divide-y divide-[var(--ds-border-subtle)] p-0">
                {lead.consultations.map((c) => (
                  <li key={c.id} className="py-2.5 first:pt-0 last:pb-0">
                    <div className="flex items-baseline justify-between gap-2 text-[12px]">
                      <strong className="text-[var(--ds-text)]">
                        {c.channel} · {c.coordinator}
                      </strong>
                      <span className="text-[11px] text-[var(--ds-text-muted)]">
                        {new Date(c.at).toLocaleString()}
                      </span>
                    </div>
                    <p className="mt-1 text-[12px] text-[var(--ds-slate)]">{c.summary}</p>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-[12px] text-[var(--ds-text-muted)]">No consultations recorded.</p>
            )}
          </Section>
        </div>
      ) : (
        <Section title="Enquiry outcome">
          {lead.authorId ? (
            <Button
              variant="secondary"
              trailingIcon={<ArrowRight className="size-4" />}
              onClick={() => onOpenAuthor(lead.authorId!)}
            >
              Open linked author ({lead.authorId})
            </Button>
          ) : (
            <p className="text-[13px] text-[var(--ds-slate)]">
              Closed enquiry; history preserved below.
            </p>
          )}
        </Section>
      )}

      <Section title="Activity history">
        <ol className="m-0 list-none divide-y divide-[var(--ds-border-subtle)] p-0">
          {[...lead.events].reverse().map((event) => (
            <li key={event.id} className="py-2.5 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <strong className="text-[13px] text-[var(--ds-text)]">{event.action}</strong>
                <span className="text-[11px] text-[var(--ds-text-muted)]">
                  {event.actorName} · {new Date(event.at).toLocaleString()}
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
