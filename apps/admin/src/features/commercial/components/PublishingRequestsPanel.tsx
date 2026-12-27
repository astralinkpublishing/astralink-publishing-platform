import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Eye, Plus, Send } from 'lucide-react';
import { Button, Dialog, Input, Section, Select, Status, Table } from '../../../design-system';
import type { StatusTone, TableColumn } from '../../../design-system';
import {
  PUBLISHING_REQUEST_TRANSITIONS,
  addConsultationRecord,
  addRequestChangeDecision,
  advancePublishingRequestStage,
  createPublishingRequest,
  customizePublishingPlan,
  openNewAgreementRevision,
  postRequestMessage,
} from '../commercialStore';
import {
  PUBLISHING_REQUEST_STAGE_LABELS,
  REGISTRATION_SOURCE_LABELS,
} from '../types';
import type {
  CommercialState,
  ConsultationEntry,
  PublishingRequest,
  PublishingRequestStage,
  RegistrationSource,
} from '../types';
import ConnectedPublishingRequestsView from './ConnectedPublishingRequestsView';
import { publishingApiUrl } from '../../../backend/publishingOperations';

const STAGE_ORDER: PublishingRequestStage[] = [
  'request_received',
  'under_review',
  'consultation',
  'revised_agreement',
  'awaiting_signature',
  'signed',
  'awaiting_payment',
  'author_activation',
];

function stageTone(stage: PublishingRequestStage): StatusTone {
  if (stage === 'signed' || stage === 'author_activation') return 'success';
  if (stage === 'awaiting_signature' || stage === 'awaiting_payment') return 'warning';
  if (stage === 'revised_agreement' || stage === 'consultation') return 'info';
  return 'neutral';
}

function formatInr(amount: number): string {
  return `₹${amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export interface PublishingRequestsPanelProps {
  commercial: CommercialState;
  onCommercialChange: (next: CommercialState) => void;
  agreementSettings?: import('../../agreements/agreementModel').PublisherAgreementSettings;
  onSaveAgreementSettings?: (
    next: import('../../agreements/agreementModel').PublisherAgreementSettings,
  ) => void | Promise<void>;
  folder?: string;
  defaultActor?: string;
  previewMode?: boolean;
  apiBaseUrl?: string | null;
  getBearerToken?: () => Promise<string | null>;
}

export default function PublishingRequestsPanel(props: PublishingRequestsPanelProps) {
  if (!props.previewMode) {
    const resolvedApiUrl =
      props.apiBaseUrl !== undefined ? props.apiBaseUrl : publishingApiUrl();
    return (
      <ConnectedPublishingRequestsView
        folder={props.folder}
        apiBaseUrl={resolvedApiUrl}
        getBearerToken={props.getBearerToken}
        defaultActor={props.defaultActor}
        agreementSettings={props.agreementSettings}
        onSaveAgreementSettings={props.onSaveAgreementSettings}
      />
    );
  }
  return <PreviewPublishingRequestsView {...props} />;
}

function PreviewPublishingRequestsView({
  commercial,
  onCommercialChange,
  defaultActor = 'Meera Nair',
}: PublishingRequestsPanelProps) {
  const runtimeMode = 'preview' as const;
  const previewMode = true;

  const [stageFilter, setStageFilter] = useState<'all' | PublishingRequestStage>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>(commercial.requests[0]?.id ?? '');
  const [detailTab, setDetailTab] = useState<'terms' | 'plan' | 'notes' | 'history'>('terms');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Dialogs
  const [newOpen, setNewOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [revisionOpen, setRevisionOpen] = useState(false);
  const [revisionReason, setRevisionReason] = useState('');

  // New request form
  const [newForm, setNewForm] = useState({
    source: 'online_request' as RegistrationSource,
    authorName: '',
    authorEmail: '',
    authorPhone: '',
    bookTitle: '',
    manuscriptSummary: '',
    planName: 'Infinity' as 'Infinity' | 'Elite',
    coordinator: defaultActor,
    customRequirements: '',
  });

  // Requested change form
  const [newChangeSummary, setNewChangeSummary] = useState('');
  const [newChangeNote, setNewChangeNote] = useState('');

  // Consultation form
  const [consultChannel, setConsultChannel] = useState<ConsultationEntry['channel']>('Phone');
  const [consultSummary, setConsultSummary] = useState('');
  const [consultFollowUp, setConsultFollowUp] = useState('');

  // Message composer
  const [msgVisibility, setMsgVisibility] = useState<'author_visible' | 'internal_only'>('author_visible');
  const [msgBody, setMsgBody] = useState('');

  const filteredRequests = useMemo(() => {
    const q = query.trim().toLowerCase();
    return commercial.requests.filter((r) => {
      if (stageFilter !== 'all' && r.stage !== stageFilter) return false;
      if (!q) return true;
      return (
        r.authorName.toLowerCase().includes(q) ||
        r.bookTitle.toLowerCase().includes(q) ||
        r.id.toLowerCase().includes(q) ||
        r.coordinator.toLowerCase().includes(q)
      );
    });
  }, [commercial.requests, stageFilter, query]);

  const active = useMemo(
    () => commercial.requests.find((r) => r.id === selectedId) ?? filteredRequests[0] ?? null,
    [commercial.requests, filteredRequests, selectedId],
  );

  // Plan customization draft synced when selecting a request
  const [planDraftKey, setPlanDraftKey] = useState('');
  const [addOnsText, setAddOnsText] = useState('');
  const [discountInr, setDiscountInr] = useState('0');
  const [deliverablesText, setDeliverablesText] = useState('');
  const [includedCopies, setIncludedCopies] = useState('10');
  const [royaltyTerms, setRoyaltyTerms] = useState('');
  const [timeline, setTimeline] = useState('');
  const [scheduleSummary, setScheduleSummary] = useState('');
  const [specialConditions, setSpecialConditions] = useState('');
  const [planSummaryNote, setPlanSummaryNote] = useState('');

  if (active && `${active.id}:${active.currentRevision}:${active.planTerms.updatedAt}` !== planDraftKey) {
    setPlanDraftKey(`${active.id}:${active.currentRevision}:${active.planTerms.updatedAt}`);
    setAddOnsText(
      active.planTerms.additionalServices.map((s) => `${s.name} | ${s.priceInr}`).join('\n'),
    );
    setDiscountInr(String(active.planTerms.negotiatedDiscountInr));
    setDeliverablesText(active.planTerms.customizedDeliverables.join('\n'));
    setIncludedCopies(String(active.planTerms.includedAuthorCopies));
    setRoyaltyTerms(active.planTerms.royaltyTerms);
    setTimeline(active.planTerms.publishingTimeline);
    setScheduleSummary(active.planTerms.paymentScheduleSummary);
    setSpecialConditions(active.planTerms.specialConditions);
    setPlanSummaryNote('');
  }

  function runAction(fn: () => CommercialState, successMessage: string) {
    setError('');
    setNotice('');
    try {
      const next = fn();
      onCommercialChange(next);
      setNotice(successMessage);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete action.');
    }
  }

  function handleCreateRequest(e: FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const nowIso = new Date().toISOString();
      const { state, created } = createPublishingRequest(commercial, newForm, nowIso, {
        mode: runtimeMode,
      });
      onCommercialChange(state);
      setSelectedId(created.id);
      setNewOpen(false);
      setNewForm({
        source: 'online_request',
        authorName: '',
        authorEmail: '',
        authorPhone: '',
        bookTitle: '',
        manuscriptSummary: '',
        planName: 'Infinity',
        coordinator: defaultActor,
        customRequirements: '',
      });
      setNotice(`Added request ${created.id}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Check required fields.');
    }
  }

  function handleSavePlan(e: FormEvent) {
    e.preventDefault();
    if (!active) return;
    const parsedAddOns = addOnsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line, idx) => {
        const [namePart, pricePart] = line.split('|').map((s) => s.trim());
        const priceInr = Number(pricePart);
        return { id: `ADD-${idx + 1}`, name: namePart || `Add-on ${idx + 1}`, priceInr };
      });
    const deliverables = deliverablesText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);

    runAction(
      () =>
        customizePublishingPlan(
          commercial,
          active.id,
          {
            additionalServices: parsedAddOns,
            negotiatedDiscountInr: Number(discountInr),
            customizedDeliverables: deliverables.length > 0 ? deliverables : active.planTerms.originalSnapshot.deliverables,
            includedAuthorCopies: Number(includedCopies),
            royaltyTerms,
            publishingTimeline: timeline,
            paymentScheduleSummary: scheduleSummary,
            specialConditions,
            actor: active.coordinator || defaultActor,
            revisionSummary: planSummaryNote || 'Updated negotiated plan terms.',
          },
          new Date().toISOString(),
          { mode: runtimeMode },
        ),
      'Changes saved.',
    );
  }

  function handleAddChange(e: FormEvent) {
    e.preventDefault();
    if (!active) return;
    runAction(
      () =>
        addRequestChangeDecision(
          commercial,
          active.id,
          { summary: newChangeSummary, status: 'pending', decisionNote: newChangeNote },
          new Date().toISOString(),
          { mode: runtimeMode },
        ),
      'Added requested change.',
    );
    setNewChangeSummary('');
    setNewChangeNote('');
  }

  function handleAddConsultation(e: FormEvent) {
    e.preventDefault();
    if (!active) return;
    runAction(
      () =>
        addConsultationRecord(
          commercial,
          active.id,
          {
            coordinator: active.coordinator || defaultActor,
            channel: consultChannel,
            summary: consultSummary,
            followUpDate: consultFollowUp,
          },
          new Date().toISOString(),
          { mode: runtimeMode },
        ),
      'Logged consultation.',
    );
    setConsultSummary('');
    setConsultFollowUp('');
  }

  function handleSendMessage(e: FormEvent) {
    e.preventDefault();
    if (!active) return;
    runAction(
      () =>
        postRequestMessage(
          commercial,
          active.id,
          {
            visibility: msgVisibility,
            sender: active.coordinator || defaultActor,
            body: msgBody,
          },
          new Date().toISOString(),
          { mode: runtimeMode },
        ),
      msgVisibility === 'author_visible' ? 'Reply sent.' : 'Note saved.',
    );
    setMsgBody('');
  }

  function handleOpenNewRevision(e: FormEvent) {
    e.preventDefault();
    if (!active) return;
    runAction(
      () =>
        openNewAgreementRevision(
          commercial,
          active.id,
          revisionReason,
          active.coordinator || defaultActor,
          new Date().toISOString(),
          { mode: runtimeMode },
        ),
      'Opened new revision.',
    );
    setRevisionReason('');
    setRevisionOpen(false);
  }

  const allowedNextStages = active ? PUBLISHING_REQUEST_TRANSITIONS[active.stage] : [];
  const isReadOnly = !previewMode;
  const planInputsDisabled = isReadOnly || Boolean(active?.agreementExecuted);

  const columns: TableColumn<PublishingRequest>[] = [
    {
      key: 'book',
      header: 'Book & author',
      render: (row) => (
        <div className="min-w-0">
          <div className="font-semibold text-[var(--ds-text)] truncate">{row.bookTitle}</div>
          <div className="text-[12px] text-[var(--ds-text-muted)]">
            {row.authorName} · {REGISTRATION_SOURCE_LABELS[row.source]}
          </div>
        </div>
      ),
    },
    {
      key: 'plan',
      header: 'Plan',
      render: (row) => (
        <div className="text-[13px] tabular-nums">
          <span className="font-medium text-[var(--ds-text)]">
            {row.planTerms.originalSnapshot.planName}
          </span>
          <span className="text-[var(--ds-text-muted)]"> · {formatInr(row.planTerms.agreedTotalInr)}</span>
        </div>
      ),
    },
    {
      key: 'stage',
      header: 'Stage',
      render: (row) => (
        <Status inline tone={stageTone(row.stage)} label={PUBLISHING_REQUEST_STAGE_LABELS[row.stage]} />
      ),
    },
    {
      key: 'followUp',
      header: 'Follow-up',
      render: (row) => (
        <span className="text-[12px] tabular-nums text-[var(--ds-text-muted)]">
          {row.followUpDate || '—'}
        </span>
      ),
    },
    {
      key: 'rev',
      header: 'Rev',
      align: 'right',
      numeric: true,
      render: (row) => (
        <span className="font-mono text-[12px] text-[var(--ds-text-muted)]">v{row.currentRevision}</span>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <Section
        title="Publishing requests"
        action={
          <Button
            size="sm"
            variant="primary"
            leadingIcon={<Plus size={14} />}
            disabled={isReadOnly}
            onClick={() => setNewOpen(true)}
          >
            New request
          </Button>
        }
      >
        <div className="space-y-4">
          {isReadOnly ? (
            <p role="status" className="text-[13px] text-[var(--ds-text-muted)]">
              Not connected · Publishing request backend service is required in connected mode.
            </p>
          ) : (
            <p role="status" className="text-[12px] text-[var(--ds-text-muted)]">
              Preview only · Agreement actions in this workspace do not execute legal contracts or unlock live payments.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <div className="w-full sm:w-64">
              <Input
                aria-label="Search requests"
                placeholder="Search author, book, or ID"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <div className="w-full sm:w-52">
              <Select
                aria-label="Filter stage"
                value={stageFilter}
                onValueChange={(v) => setStageFilter(v as 'all' | PublishingRequestStage)}
                options={[
                  { value: 'all', label: 'All stages' },
                  ...STAGE_ORDER.map((s) => ({ value: s, label: PUBLISHING_REQUEST_STAGE_LABELS[s] })),
                ]}
              />
            </div>
          </div>

          <Table
            columns={columns}
            rows={filteredRequests}
            rowKey={(r) => r.id}
            onRowClick={(row) => {
              setSelectedId(row.id);
              setError('');
              setNotice('');
            }}
            emptyTitle="No publishing requests"
            emptyDescription={
              isReadOnly
                ? 'Connected publishing requests will appear here once synced.'
                : 'Add an online or offline publishing request to start negotiation.'
            }
          />
        </div>
      </Section>

      {active && (
        <Section
          title={`${active.bookTitle} · ${active.authorName}`}
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="secondary" leadingIcon={<Eye size={14} />} onClick={() => setPreviewOpen(true)}>
                Preview
              </Button>
              {!active.agreementExecuted ? (
                active.stage === 'awaiting_signature' ? (
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={isReadOnly}
                    onClick={() =>
                      runAction(
                        () =>
                          advancePublishingRequestStage(
                            commercial,
                            active.id,
                            'signed',
                            active.coordinator || defaultActor,
                            new Date().toISOString(),
                            { mode: runtimeMode },
                          ),
                        'Simulated signature recorded (preview only).',
                      )
                    }
                  >
                    Simulate signature (preview)
                  </Button>
                ) : allowedNextStages.includes('awaiting_signature') ? (
                  <Button
                    size="sm"
                    variant="primary"
                    leadingIcon={<Send size={14} />}
                    disabled={isReadOnly}
                    onClick={() =>
                      runAction(
                        () =>
                          advancePublishingRequestStage(
                            commercial,
                            active.id,
                            'awaiting_signature',
                            active.coordinator || defaultActor,
                            new Date().toISOString(),
                            { mode: runtimeMode },
                          ),
                        'Sent revised agreement for signature.',
                      )
                    }
                  >
                    Send for signature
                  </Button>
                ) : null
              ) : (
                <>
                  {active.stage === 'signed' && (
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={isReadOnly}
                      onClick={() =>
                        runAction(
                          () =>
                            advancePublishingRequestStage(
                              commercial,
                              active.id,
                              'awaiting_payment',
                              active.coordinator || defaultActor,
                              new Date().toISOString(),
                              { mode: runtimeMode },
                            ),
                          'Moved to awaiting payment.',
                        )
                      }
                    >
                      Proceed to payment
                    </Button>
                  )}
                  {active.stage === 'awaiting_payment' && (
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={isReadOnly}
                      onClick={() =>
                        runAction(
                          () =>
                            advancePublishingRequestStage(
                              commercial,
                              active.id,
                              'author_activation',
                              active.coordinator || defaultActor,
                              new Date().toISOString(),
                              { mode: runtimeMode },
                            ),
                          'Ready for author activation.',
                        )
                      }
                    >
                      Activate author
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={isReadOnly}
                    onClick={() => setRevisionOpen(true)}
                  >
                    New revision
                  </Button>
                </>
              )}
            </div>
          }
        >
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px] text-[var(--ds-text-muted)]">
              <Status inline tone={stageTone(active.stage)} label={PUBLISHING_REQUEST_STAGE_LABELS[active.stage]} />
              <span>·</span>
              <span>Rev v{active.currentRevision}</span>
              <span>·</span>
              <span className="tabular-nums font-medium text-[var(--ds-text)]">
                {formatInr(active.planTerms.agreedTotalInr)}
              </span>
              <span>·</span>
              <span>{active.paymentReady ? 'Payment unlocked' : 'Payment blocked until signed'}</span>
              {active.verificationContract?.verifiedSignatureStatus === 'simulated_preview' && (
                <>
                  <span>·</span>
                  <span>Preview only</span>
                </>
              )}
              <span>·</span>
              <span>Lead: {active.coordinator}</span>
            </div>

            <div className="flex flex-wrap items-center gap-1 border-y border-[var(--ds-border-subtle)] py-2.5">
              {STAGE_ORDER.map((stage) => {
                const isCurrent = active.stage === stage;
                const isAllowed = !isReadOnly && !isCurrent && allowedNextStages.includes(stage);
                return (
                  <button
                    key={stage}
                    type="button"
                    disabled={!isAllowed}
                    onClick={() =>
                      runAction(
                        () =>
                          advancePublishingRequestStage(
                            commercial,
                            active.id,
                            stage,
                            active.coordinator || defaultActor,
                            new Date().toISOString(),
                            { mode: runtimeMode },
                          ),
                        `Moved to ${PUBLISHING_REQUEST_STAGE_LABELS[stage]}.`,
                      )
                    }
                    className={
                      'rounded-md px-2.5 py-1 text-[12px] font-medium whitespace-nowrap transition-colors ' +
                      (isCurrent
                        ? 'bg-[var(--ds-navy)] text-white'
                        : isAllowed
                          ? 'text-[var(--ds-slate)] hover:bg-[var(--ds-surface-hover)] hover:text-[var(--ds-text)]'
                          : 'text-[var(--ds-text-muted)] opacity-50 cursor-not-allowed')
                    }
                  >
                    {PUBLISHING_REQUEST_STAGE_LABELS[stage]}
                  </button>
                );
              })}
            </div>

            {error && (
              <p role="alert" className="text-[13px] font-medium text-[var(--ds-danger-text)]">
                {error}
              </p>
            )}
            {notice && (
              <p role="status" className="text-[13px] font-medium text-[var(--ds-success-text)]">
                {notice}
              </p>
            )}

            <div className="inline-flex rounded-lg bg-[var(--ds-surface-subtle)] p-1">
              {(
                [
                  { id: 'terms', label: 'Terms & changes' },
                  { id: 'plan', label: 'Plan customization' },
                  { id: 'notes', label: 'Consultation & notes' },
                  { id: 'history', label: `Revisions (${active.revisions.length})` },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setDetailTab(t.id)}
                  className={
                    'rounded-md px-3 py-1.5 text-[12px] font-medium whitespace-nowrap transition-colors ' +
                    (detailTab === t.id
                      ? 'bg-[var(--ds-surface)] text-[var(--ds-text)] shadow-xs'
                      : 'text-[var(--ds-slate)] hover:text-[var(--ds-text)]')
                  }
                >
                  {t.label}
                </button>
              ))}
            </div>

            {detailTab === 'terms' && (
              <div className="space-y-5">
                <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-[13px] sm:grid-cols-2">
                  <div>
                    <dt className="text-[12px] text-[var(--ds-text-muted)]">Author contact</dt>
                    <dd className="text-[var(--ds-text)]">
                      {active.authorEmail || '—'} · {active.authorPhone || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[12px] text-[var(--ds-text-muted)]">Standard agreement</dt>
                    <dd className="text-[var(--ds-text)]">{active.standardTermsRef}</dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-[12px] text-[var(--ds-text-muted)]">Manuscript summary</dt>
                    <dd className="text-[var(--ds-text)]">{active.manuscriptSummary || '—'}</dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-[12px] text-[var(--ds-text-muted)]">Custom requirements</dt>
                    <dd className="text-[var(--ds-text)]">{active.customRequirements || 'None'}</dd>
                  </div>
                </dl>

                <div className="space-y-3 border-t border-[var(--ds-border-subtle)] pt-4">
                  <h4 className="text-[13px] font-semibold text-[var(--ds-text)]">Requested changes</h4>
                  {active.requestedChanges.length === 0 ? (
                    <p className="text-[13px] text-[var(--ds-text-muted)]">No requested changes yet.</p>
                  ) : (
                    <div className="divide-y divide-[var(--ds-border-subtle)]">
                      {active.requestedChanges.map((item) => (
                        <div key={item.id} className="flex flex-wrap items-start justify-between gap-3 py-2.5">
                          <div className="min-w-0 flex-1">
                            <div className="text-[13px] text-[var(--ds-text)]">{item.summary}</div>
                            {item.decisionNote && (
                              <div className="text-[12px] text-[var(--ds-text-muted)]">{item.decisionNote}</div>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <Status
                              inline
                              tone={
                                item.status === 'accepted'
                                  ? 'success'
                                  : item.status === 'rejected'
                                    ? 'danger'
                                    : 'warning'
                              }
                              label={item.status === 'accepted' ? 'Accepted' : item.status === 'rejected' ? 'Rejected' : 'Pending'}
                            />
                            {!active.agreementExecuted && !isReadOnly && (
                              <>
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onClick={() =>
                                    runAction(
                                      () =>
                                        addRequestChangeDecision(
                                          commercial,
                                          active.id,
                                          {
                                            changeId: item.id,
                                            status: 'accepted',
                                            decisionNote: item.decisionNote || 'Accepted into revised agreement.',
                                          },
                                          new Date().toISOString(),
                                          { mode: runtimeMode },
                                        ),
                                      'Marked change accepted.',
                                    )
                                  }
                                >
                                  Accept
                                </Button>
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onClick={() =>
                                    runAction(
                                      () =>
                                        addRequestChangeDecision(
                                          commercial,
                                          active.id,
                                          {
                                            changeId: item.id,
                                            status: 'rejected',
                                            decisionNote: item.decisionNote || 'Declined under package terms.',
                                          },
                                          new Date().toISOString(),
                                          { mode: runtimeMode },
                                        ),
                                      'Marked change rejected.',
                                    )
                                  }
                                >
                                  Reject
                                </Button>
                              </>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {!active.agreementExecuted && !isReadOnly && (
                    <form onSubmit={handleAddChange} className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-3">
                      <Input
                        label="Add requested change"
                        placeholder="Clause or deliverable request"
                        value={newChangeSummary}
                        onChange={(e) => setNewChangeSummary(e.target.value)}
                        wrapperClassName="sm:col-span-2"
                      />
                      <Input
                        label="Coordinator note"
                        placeholder="Optional response"
                        value={newChangeNote}
                        onChange={(e) => setNewChangeNote(e.target.value)}
                      />
                      <div className="sm:col-span-3">
                        <Button type="submit" size="sm" variant="secondary">
                          Add change
                        </Button>
                      </div>
                    </form>
                  )}
                </div>
              </div>
            )}

            {detailTab === 'plan' && (
              <form onSubmit={handleSavePlan} className="space-y-4">
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px] text-[var(--ds-text-muted)]">
                  <span>
                    Base plan: <strong className="text-[var(--ds-text)]">{active.planTerms.originalSnapshot.planName}</strong>
                  </span>
                  <span className="tabular-nums">
                    Catalog price: {formatInr(active.planTerms.originalSnapshot.basePriceInr)}
                  </span>
                  <span className="tabular-nums">
                    Agreed total: <strong className="text-[var(--ds-text)]">{formatInr(active.planTerms.agreedTotalInr)}</strong>
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Input
                    label="Negotiated discount (INR)"
                    type="number"
                    min={0}
                    disabled={planInputsDisabled}
                    value={discountInr}
                    onChange={(e) => setDiscountInr(e.target.value)}
                  />
                  <Input
                    label="Included author copies"
                    type="number"
                    min={0}
                    disabled={planInputsDisabled}
                    value={includedCopies}
                    onChange={(e) => setIncludedCopies(e.target.value)}
                  />
                  <Input
                    label="Royalty terms"
                    disabled={planInputsDisabled}
                    value={royaltyTerms}
                    onChange={(e) => setRoyaltyTerms(e.target.value)}
                  />
                  <Input
                    label="Publishing timeline"
                    disabled={planInputsDisabled}
                    value={timeline}
                    onChange={(e) => setTimeline(e.target.value)}
                  />
                  <Input
                    label="Payment schedule"
                    disabled={planInputsDisabled}
                    value={scheduleSummary}
                    onChange={(e) => setScheduleSummary(e.target.value)}
                    wrapperClassName="sm:col-span-2"
                  />
                  <label className="block space-y-1.5 text-[12px] font-medium text-[var(--ds-slate)]">
                    <span>Additional services (Name | Price per line)</span>
                    <textarea
                      rows={3}
                      disabled={planInputsDisabled}
                      value={addOnsText}
                      onChange={(e) => setAddOnsText(e.target.value)}
                      className="w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 py-2 text-[13px] text-[var(--ds-text)]"
                    />
                  </label>
                  <label className="block space-y-1.5 text-[12px] font-medium text-[var(--ds-slate)]">
                    <span>Customized deliverables (one per line)</span>
                    <textarea
                      rows={3}
                      disabled={planInputsDisabled}
                      value={deliverablesText}
                      onChange={(e) => setDeliverablesText(e.target.value)}
                      className="w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 py-2 text-[13px] text-[var(--ds-text)]"
                    />
                  </label>
                  <Input
                    label="Special contractual conditions"
                    disabled={planInputsDisabled}
                    value={specialConditions}
                    onChange={(e) => setSpecialConditions(e.target.value)}
                    wrapperClassName="sm:col-span-2"
                  />
                  {!planInputsDisabled && (
                    <Input
                      label="Revision summary"
                      placeholder="Short note for revision log"
                      value={planSummaryNote}
                      onChange={(e) => setPlanSummaryNote(e.target.value)}
                      wrapperClassName="sm:col-span-2"
                    />
                  )}
                </div>

                {active.agreementExecuted ? (
                  <p className="text-[12px] text-[var(--ds-text-muted)]">
                    Executed agreement is locked. Use New revision for material changes.
                  </p>
                ) : (
                  <Button type="submit" size="sm" variant="primary" disabled={isReadOnly}>
                    Save changes
                  </Button>
                )}
              </form>
            )}

            {detailTab === 'notes' && (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <div className="space-y-4">
                  <h4 className="text-[13px] font-semibold text-[var(--ds-text)]">Consultations</h4>
                  <form onSubmit={handleAddConsultation} className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <Select
                        label="Channel"
                        value={consultChannel}
                        onValueChange={(v) => setConsultChannel(v as ConsultationEntry['channel'])}
                        options={[
                          { value: 'Phone', label: 'Phone' },
                          { value: 'WhatsApp', label: 'WhatsApp' },
                          { value: 'Video call', label: 'Video call' },
                          { value: 'Office visit', label: 'Office visit' },
                          { value: 'Email', label: 'Email' },
                        ]}
                      />
                      <Input
                        label="Follow-up date"
                        type="date"
                        disabled={isReadOnly}
                        value={consultFollowUp}
                        onChange={(e) => setConsultFollowUp(e.target.value)}
                      />
                    </div>
                    <Input
                      label="Summary"
                      placeholder="Key discussion outcome"
                      disabled={isReadOnly}
                      value={consultSummary}
                      onChange={(e) => setConsultSummary(e.target.value)}
                    />
                    <Button type="submit" size="sm" variant="secondary" disabled={isReadOnly}>
                      Log consultation
                    </Button>
                  </form>

                  <div className="divide-y divide-[var(--ds-border-subtle)] pt-2">
                    {active.consultations.map((c) => (
                      <div key={c.id} className="py-2.5 text-[13px]">
                        <div className="text-[12px] text-[var(--ds-text-muted)]">
                          {c.channel} · {c.coordinator} · {c.at.slice(0, 10)}
                          {c.followUpDate ? ` · Follow-up ${c.followUpDate}` : ''}
                        </div>
                        <div className="text-[var(--ds-text)]">{c.summary}</div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-4">
                  <h4 className="text-[13px] font-semibold text-[var(--ds-text)]">Notes & author responses</h4>
                  <form onSubmit={handleSendMessage} className="space-y-3">
                    <Select
                      label="Visibility"
                      value={msgVisibility}
                      onValueChange={(v) => setMsgVisibility(v as 'author_visible' | 'internal_only')}
                      options={[
                        { value: 'author_visible', label: 'Author visible' },
                        { value: 'internal_only', label: 'Internal only' },
                      ]}
                    />
                    <Input
                      label="Message"
                      disabled={isReadOnly}
                      placeholder={msgVisibility === 'author_visible' ? 'Reply to author' : 'Private team note'}
                      value={msgBody}
                      onChange={(e) => setMsgBody(e.target.value)}
                    />
                    <Button type="submit" size="sm" variant="secondary" disabled={isReadOnly}>
                      {msgVisibility === 'author_visible' ? 'Send reply' : 'Save note'}
                    </Button>
                  </form>

                  <div className="divide-y divide-[var(--ds-border-subtle)] pt-2">
                    {active.messages.map((m) => (
                      <div key={m.id} className="py-2.5 text-[13px]">
                        <div className="text-[12px] text-[var(--ds-text-muted)]">
                          {m.visibility === 'author_visible' ? 'Author visible' : 'Internal'} · {m.sender} · {m.at.slice(0, 10)}
                        </div>
                        <div className="text-[var(--ds-text)]">{m.body}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {detailTab === 'history' && (
              <div className="space-y-4">
                <div className="divide-y divide-[var(--ds-border-subtle)]">
                  {active.revisions.map((rev, idx) => (
                    <div key={`${rev.revision}-${idx}`} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-[13px]">
                      <div>
                        <span className="font-mono text-[12px] font-semibold text-[var(--ds-text)]">v{rev.revision}</span>
                        <span className="mx-2 text-[var(--ds-text-muted)]">·</span>
                        <span className="text-[var(--ds-text)]">{rev.summary}</span>
                        <div className="text-[12px] text-[var(--ds-text-muted)]">
                          {rev.actor} · {rev.at.slice(0, 10)}
                        </div>
                      </div>
                      <span className="font-mono text-[13px] tabular-nums text-[var(--ds-text)]">
                        {formatInr(rev.agreedTotalInr)}
                      </span>
                    </div>
                  ))}
                </div>

                {(active.historicalSignedSnapshots?.length ?? 0) > 0 && (
                  <div className="border-t border-[var(--ds-border-subtle)] pt-3">
                    <h4 className="mb-2 text-[12px] font-semibold text-[var(--ds-slate)]">
                      Signed snapshots ({active.historicalSignedSnapshots!.length})
                    </h4>
                    <div className="divide-y divide-[var(--ds-border-subtle)] text-[12px]">
                      {active.historicalSignedSnapshots!.map((snap, idx) => (
                        <div key={`${snap.revision}-${idx}`} className="flex flex-wrap justify-between gap-2 py-2">
                          <span className="text-[var(--ds-text)]">
                            <strong>v{snap.revision}</strong> · {formatInr(snap.agreedTotalInr)} ·{' '}
                            {snap.verifiedSignatureStatus === 'simulated_preview'
                              ? 'Preview only'
                              : 'Verified'}
                          </span>
                          <span className="font-mono text-[var(--ds-text-muted)]">
                            {snap.executedAt.slice(0, 10)} · {snap.executionSnapshotDigest}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </Section>
      )}

      <Dialog open={newOpen} onOpenChange={setNewOpen} title="New publishing request" maxWidth="md">
        <form onSubmit={handleCreateRequest} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Select
              label="Source"
              value={newForm.source}
              onValueChange={(v) => setNewForm((f) => ({ ...f, source: v as RegistrationSource }))}
              options={(Object.keys(REGISTRATION_SOURCE_LABELS) as RegistrationSource[]).map((k) => ({
                value: k,
                label: REGISTRATION_SOURCE_LABELS[k],
              }))}
            />
            <Select
              label="Package"
              value={newForm.planName}
              onValueChange={(v) => setNewForm((f) => ({ ...f, planName: v as 'Infinity' | 'Elite' }))}
              options={[
                { value: 'Infinity', label: 'Infinity · ₹18,500' },
                { value: 'Elite', label: 'Elite · ₹34,500' },
              ]}
            />
            <Input
              label="Author name"
              required
              value={newForm.authorName}
              onChange={(e) => setNewForm((f) => ({ ...f, authorName: e.target.value }))}
            />
            <Input
              label="Book title"
              required
              value={newForm.bookTitle}
              onChange={(e) => setNewForm((f) => ({ ...f, bookTitle: e.target.value }))}
            />
            <Input
              label="Email"
              type="email"
              value={newForm.authorEmail}
              onChange={(e) => setNewForm((f) => ({ ...f, authorEmail: e.target.value }))}
            />
            <Input
              label="Phone"
              value={newForm.authorPhone}
              onChange={(e) => setNewForm((f) => ({ ...f, authorPhone: e.target.value }))}
            />
            <Input
              label="Coordinator"
              value={newForm.coordinator}
              onChange={(e) => setNewForm((f) => ({ ...f, coordinator: e.target.value }))}
            />
            <Input
              label="Manuscript details"
              value={newForm.manuscriptSummary}
              onChange={(e) => setNewForm((f) => ({ ...f, manuscriptSummary: e.target.value }))}
            />
            <Input
              label="Custom requirements"
              value={newForm.customRequirements}
              onChange={(e) => setNewForm((f) => ({ ...f, customRequirements: e.target.value }))}
              wrapperClassName="sm:col-span-2"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setNewOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={isReadOnly}>
              Create request
            </Button>
          </div>
        </form>
      </Dialog>

      {active && (
        <Dialog
          open={previewOpen}
          onOpenChange={setPreviewOpen}
          title={`Agreement preview · v${active.currentRevision}`}
          maxWidth="lg"
        >
          <div className="space-y-4 text-[13px]">
            <dl className="divide-y divide-[var(--ds-border-subtle)]">
              <div className="grid grid-cols-3 py-2">
                <dt className="text-[var(--ds-text-muted)]">Author</dt>
                <dd className="col-span-2 font-medium text-[var(--ds-text)]">
                  {active.authorName} ({active.authorEmail || '—'})
                </dd>
              </div>
              <div className="grid grid-cols-3 py-2">
                <dt className="text-[var(--ds-text-muted)]">Title</dt>
                <dd className="col-span-2 font-medium text-[var(--ds-text)]">{active.bookTitle}</dd>
              </div>
              <div className="grid grid-cols-3 py-2">
                <dt className="text-[var(--ds-text-muted)]">Base plan</dt>
                <dd className="col-span-2 tabular-nums">
                  {active.planTerms.originalSnapshot.planName} ·{' '}
                  {formatInr(active.planTerms.originalSnapshot.basePriceInr)}
                </dd>
              </div>
              <div className="grid grid-cols-3 py-2">
                <dt className="text-[var(--ds-text-muted)]">Add-ons</dt>
                <dd className="col-span-2">
                  {active.planTerms.additionalServices.length === 0
                    ? 'None'
                    : active.planTerms.additionalServices
                        .map((s) => `${s.name} (${formatInr(s.priceInr)})`)
                        .join(', ')}
                </dd>
              </div>
              <div className="grid grid-cols-3 py-2">
                <dt className="text-[var(--ds-text-muted)]">Discount</dt>
                <dd className="col-span-2 tabular-nums">
                  {formatInr(active.planTerms.negotiatedDiscountInr)}
                </dd>
              </div>
              <div className="grid grid-cols-3 py-2">
                <dt className="text-[var(--ds-text-muted)]">Agreed total</dt>
                <dd className="col-span-2 font-semibold tabular-nums text-[var(--ds-text)]">
                  {formatInr(active.planTerms.agreedTotalInr)}
                </dd>
              </div>
              <div className="grid grid-cols-3 py-2">
                <dt className="text-[var(--ds-text-muted)]">Deliverables</dt>
                <dd className="col-span-2">{active.planTerms.customizedDeliverables.join(' · ')}</dd>
              </div>
              <div className="grid grid-cols-3 py-2">
                <dt className="text-[var(--ds-text-muted)]">Author copies</dt>
                <dd className="col-span-2 tabular-nums">{active.planTerms.includedAuthorCopies} complimentary</dd>
              </div>
              <div className="grid grid-cols-3 py-2">
                <dt className="text-[var(--ds-text-muted)]">Royalties</dt>
                <dd className="col-span-2">{active.planTerms.royaltyTerms}</dd>
              </div>
              <div className="grid grid-cols-3 py-2">
                <dt className="text-[var(--ds-text-muted)]">Timeline</dt>
                <dd className="col-span-2">{active.planTerms.publishingTimeline}</dd>
              </div>
              <div className="grid grid-cols-3 py-2">
                <dt className="text-[var(--ds-text-muted)]">Payment schedule</dt>
                <dd className="col-span-2">{active.planTerms.paymentScheduleSummary || '—'}</dd>
              </div>
              <div className="grid grid-cols-3 py-2">
                <dt className="text-[var(--ds-text-muted)]">Special conditions</dt>
                <dd className="col-span-2">{active.planTerms.specialConditions || 'None'}</dd>
              </div>
            </dl>
          </div>
        </Dialog>
      )}

      <Dialog
        open={revisionOpen}
        onOpenChange={setRevisionOpen}
        title="Open new agreement revision"
        maxWidth="sm"
      >
        <form onSubmit={handleOpenNewRevision} className="space-y-4">
          <Input
            label="Reason for revision"
            required
            placeholder="Describe material term change"
            value={revisionReason}
            onChange={(e) => setRevisionReason(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setRevisionOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={isReadOnly}>
              Create revision
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
