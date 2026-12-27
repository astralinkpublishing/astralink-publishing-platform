import { useState } from 'react';
import type { FormEvent } from 'react';
import { Button, Input, Section, Select, Status } from '../../../design-system';
import type { JourneyMilestone } from '../../projects/publishingJourney';
import { updateProjectProgressExtension } from '../commercialStore';
import type { CommercialState } from '../types';

export interface ProjectProgressControlsProps {
  projectId: string;
  milestones: JourneyMilestone[];
  commercial: CommercialState;
  onCommercialChange: (next: CommercialState) => void;
  defaultActor?: string;
  previewMode?: boolean;
}

export default function ProjectProgressControls({
  projectId,
  milestones,
  commercial,
  onCommercialChange,
  defaultActor = 'Rohan Kulkarni',
  previewMode = true,
}: ProjectProgressControlsProps) {
  const runtimeMode = previewMode ? 'preview' : 'connected';
  const isReadOnly = !previewMode;
  const ext = commercial.progressExtensions[projectId];

  const [syncedKey, setSyncedKey] = useState('');
  const [assignedLead, setAssignedLead] = useState(ext?.assignedLead ?? defaultActor);
  const [pendingAction, setPendingAction] = useState(ext?.pendingAuthorAction ?? '');
  const [revisionSummary, setRevisionSummary] = useState(ext?.revisionSummary ?? '');
  const [paymentHold, setPaymentHold] = useState(ext?.paymentHold ?? false);
  const [paymentHoldReason, setPaymentHoldReason] = useState(ext?.paymentHoldReason ?? '');

  const [noteMilestoneId, setNoteMilestoneId] = useState(milestones[0]?.id ?? 'design');
  const [noteVisibility, setNoteVisibility] = useState<'author_visible' | 'internal_only'>('author_visible');
  const [noteBody, setNoteBody] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  if (`${projectId}:${ext?.assignedLead ?? ''}:${ext?.paymentHold ?? false}` !== syncedKey) {
    setSyncedKey(`${projectId}:${ext?.assignedLead ?? ''}:${ext?.paymentHold ?? false}`);
    setAssignedLead(ext?.assignedLead ?? defaultActor);
    setPendingAction(ext?.pendingAuthorAction ?? '');
    setRevisionSummary(ext?.revisionSummary ?? '');
    setPaymentHold(ext?.paymentHold ?? false);
    setPaymentHoldReason(ext?.paymentHoldReason ?? '');
  }

  function handleSaveControls(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const next = updateProjectProgressExtension(
        commercial,
        projectId,
        {
          assignedLead,
          pendingAuthorAction: pendingAction,
          revisionSummary,
          paymentHold,
          paymentHoldReason,
        },
        { mode: runtimeMode },
      );
      onCommercialChange(next);
      setNotice('Changes saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save progress settings.');
    }
  }

  function handleAddNote(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const next = updateProjectProgressExtension(
        commercial,
        projectId,
        {
          newNote: {
            milestoneId: noteMilestoneId,
            visibility: noteVisibility,
            author: assignedLead || defaultActor,
            body: noteBody,
            at: new Date().toISOString(),
          },
        },
        { mode: runtimeMode },
      );
      onCommercialChange(next);
      setNoteBody('');
      setNotice(noteVisibility === 'author_visible' ? 'Update posted.' : 'Note saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save note.');
    }
  }

  function handleEstimateChange(milestoneId: string, date: string) {
    setError('');
    setNotice('');
    try {
      onCommercialChange(
        updateProjectProgressExtension(
          commercial,
          projectId,
          { milestoneEstimate: { milestoneId, date } },
          { mode: runtimeMode },
        ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update estimate.');
    }
  }

  return (
    <Section
      title="Author progress controls"
      action={
        paymentHold ? (
          <Status inline tone="warning" label="Payment hold active" />
        ) : (
          <Status inline tone="success" label="Active" />
        )
      }
    >
      <div className="space-y-5">
        {isReadOnly && (
          <p role="status" className="text-[13px] text-[var(--ds-text-muted)]">
            Preview only — progress annotations require backend sync.
          </p>
        )}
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

        <form onSubmit={handleSaveControls} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Input
              label="Assigned lead"
              disabled={isReadOnly}
              value={assignedLead}
              onChange={(e) => setAssignedLead(e.target.value)}
            />
            <Input
              label="Pending author action"
              disabled={isReadOnly}
              placeholder="e.g. Approve cover proof"
              value={pendingAction}
              onChange={(e) => setPendingAction(e.target.value)}
            />
            <Input
              label="Revision summary"
              disabled={isReadOnly}
              placeholder="Current editorial or proof status"
              value={revisionSummary}
              onChange={(e) => setRevisionSummary(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="flex items-center gap-2 self-end pb-2 text-[13px] text-[var(--ds-text)]">
              <input
                type="checkbox"
                disabled={isReadOnly}
                className="size-4 accent-[var(--ds-navy)]"
                checked={paymentHold}
                onChange={(e) => setPaymentHold(e.target.checked)}
              />
              <span>Payment hold</span>
            </label>
            <Input
              label="Hold reason"
              disabled={isReadOnly || !paymentHold}
              placeholder="Optional note"
              value={paymentHoldReason}
              onChange={(e) => setPaymentHoldReason(e.target.value)}
              wrapperClassName="sm:col-span-2"
            />
          </div>

          <div className="border-t border-[var(--ds-border-subtle)] pt-3">
            <div className="mb-2 text-[12px] font-semibold text-[var(--ds-slate)]">
              Milestone estimates
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {milestones.map((m) => (
                <Input
                  key={m.id}
                  label={m.label}
                  type="date"
                  disabled={isReadOnly}
                  value={ext?.estimatedDatesByMilestone[m.id] ?? ''}
                  onChange={(e) => handleEstimateChange(m.id, e.target.value)}
                />
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[12px] text-[var(--ds-text-muted)]">
              Payment hold pauses milestones only; author access stays active.
            </span>
            <Button type="submit" size="sm" variant="primary" disabled={isReadOnly}>
              Save changes
            </Button>
          </div>
        </form>

        <div className="space-y-3 border-t border-[var(--ds-border-subtle)] pt-4">
          <div className="text-[12px] font-semibold text-[var(--ds-slate)]">Milestone updates</div>
          <form onSubmit={handleAddNote} className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <Select
              label="Milestone"
              value={noteMilestoneId}
              onValueChange={setNoteMilestoneId}
              options={milestones.map((m) => ({ value: m.id, label: m.label }))}
            />
            <Select
              label="Visibility"
              value={noteVisibility}
              onValueChange={(v) => setNoteVisibility(v as 'author_visible' | 'internal_only')}
              options={[
                { value: 'author_visible', label: 'Author visible' },
                { value: 'internal_only', label: 'Internal only' },
              ]}
            />
            <Input
              label="Update"
              disabled={isReadOnly}
              placeholder="Share progress or internal note"
              value={noteBody}
              onChange={(e) => setNoteBody(e.target.value)}
              wrapperClassName="sm:col-span-2"
            />
            <div className="sm:col-span-4 flex justify-end">
              <Button type="submit" size="sm" variant="secondary" disabled={isReadOnly}>
                {noteVisibility === 'author_visible' ? 'Post to author' : 'Save internal note'}
              </Button>
            </div>
          </form>

          {(ext?.updates ?? []).length > 0 && (
            <div className="divide-y divide-[var(--ds-border-subtle)] text-[13px]">
              {(ext?.updates ?? []).map((u) => (
                <div key={u.id} className="py-2">
                  <div className="text-[12px] text-[var(--ds-text-muted)]">
                    {u.visibility === 'author_visible' ? 'Author visible' : 'Internal'} · {u.milestoneId} ·{' '}
                    {u.author} · {u.at.slice(0, 10)}
                  </div>
                  <div className="text-[var(--ds-text)]">{u.body}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Section>
  );
}
