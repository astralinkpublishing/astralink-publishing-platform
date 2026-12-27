import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Button, Input, Section, Select, Status, Table } from '../../../design-system';
import type { TableColumn } from '../../../design-system';
import {
  addReceivableFollowUp,
  deriveReceivablesSummary,
  updateReminderPolicy,
} from '../commercialStore';
import type { CommercialState, ReceivableFollowUp } from '../types';

function formatInr(amount: number): string {
  return `₹${amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export interface ReceivablesPanelProps {
  commercial: CommercialState;
  onCommercialChange: (next: CommercialState) => void;
  authorNameMap?: Record<string, string>;
  projectTitleMap?: Record<string, string>;
  onOpenProjectPayment?: (projectId: string) => void;
  previewMode?: boolean;
}

export default function ReceivablesPanel({
  commercial,
  onCommercialChange,
  authorNameMap = {},
  projectTitleMap = {},
  onOpenProjectPayment,
  previewMode = true,
}: ReceivablesPanelProps) {
  const runtimeMode = previewMode ? 'preview' : 'connected';
  const isReadOnly = !previewMode;
  const todayIso = new Date().toISOString().slice(0, 10);
  const summary = useMemo(
    () => deriveReceivablesSummary(commercial, todayIso),
    [commercial, todayIso],
  );

  const [followProjectId, setFollowProjectId] = useState(
    commercial.paymentPlans[0]?.projectId ?? '',
  );
  const [channel, setChannel] = useState<ReceivableFollowUp['channel']>('Phone');
  const [coordinator, setCoordinator] = useState('Rohan Kulkarni');
  const [note, setNote] = useState('');
  const [nextDate, setNextDate] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [daysBefore, setDaysBefore] = useState(String(commercial.reminderPolicy.daysBeforeDue));
  const [repeatDays, setRepeatDays] = useState(String(commercial.reminderPolicy.overdueRepeatDays));
  const [remindersEnabled, setRemindersEnabled] = useState(commercial.reminderPolicy.enabled);

  function handleAddFollowUp(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    const targetPlan = commercial.paymentPlans.find((p) => p.projectId === followProjectId);
    if (!targetPlan) {
      setError('Select a project first.');
      return;
    }
    try {
      const next = addReceivableFollowUp(
        commercial,
        {
          projectId: targetPlan.projectId,
          authorId: targetPlan.authorId,
          coordinator,
          channel,
          note,
          nextFollowUpDate: nextDate,
        },
        new Date().toISOString(),
        { mode: runtimeMode },
      );
      onCommercialChange(next);
      setNote('');
      setNextDate('');
      setNotice('Logged follow-up.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to log follow-up.');
    }
  }

  function handleSavePolicy(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const next = updateReminderPolicy(
        commercial,
        {
          enabled: remindersEnabled,
          daysBeforeDue: Number(daysBefore) || 3,
          overdueRepeatDays: Number(repeatDays) || 5,
        },
        { mode: runtimeMode },
      );
      onCommercialChange(next);
      setNotice('Changes saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save reminder policy.');
    }
  }

  const projectColumns: TableColumn<(typeof summary.byProject)[number]>[] = [
    {
      key: 'project',
      header: 'Project',
      render: (row) => (
        <div>
          <div className="font-semibold text-[var(--ds-text)]">
            {projectTitleMap[row.projectId] ?? row.projectId}
          </div>
          <div className="text-[12px] text-[var(--ds-text-muted)]">
            {authorNameMap[row.authorId] ?? row.authorId} · {row.coordinator}
          </div>
        </div>
      ),
    },
    {
      key: 'outstanding',
      header: 'Outstanding',
      align: 'right',
      numeric: true,
      render: (row) => (
        <span className="font-mono text-[13px] tabular-nums font-medium text-[var(--ds-text)]">
          {formatInr(row.outstandingInr)}
        </span>
      ),
    },
    {
      key: 'overdue',
      header: 'Overdue',
      align: 'right',
      numeric: true,
      render: (row) =>
        row.overdueInr > 0 ? (
          <Status inline tone="danger" label={formatInr(row.overdueInr)} />
        ) : (
          <span className="text-[12px] text-[var(--ds-text-muted)]">—</span>
        ),
    },
    {
      key: 'nextDue',
      header: 'Next due',
      render: (row) => (
        <span className="text-[12px] tabular-nums text-[var(--ds-text-muted)]">
          {row.nextDueDate || (row.outstandingInr === 0 ? 'Cleared' : 'Overdue')}
        </span>
      ),
    },
    {
      key: 'open',
      header: '',
      align: 'right',
      render: (row) =>
        onOpenProjectPayment ? (
          <Button size="sm" variant="secondary" onClick={() => onOpenProjectPayment(row.projectId)}>
            Open
          </Button>
        ) : null,
    },
  ];

  const authorColumns: TableColumn<(typeof summary.byAuthor)[number]>[] = [
    {
      key: 'author',
      header: 'Author',
      render: (row) => (
        <span className="font-medium text-[var(--ds-text)]">
          {authorNameMap[row.authorId] ?? row.authorId}
        </span>
      ),
    },
    {
      key: 'outstanding',
      header: 'Outstanding',
      align: 'right',
      numeric: true,
      render: (row) => (
        <span className="font-mono text-[13px] tabular-nums text-[var(--ds-text)]">
          {formatInr(row.outstandingInr)}
        </span>
      ),
    },
    {
      key: 'overdue',
      header: 'Overdue',
      align: 'right',
      numeric: true,
      render: (row) => (
        <span className="font-mono text-[13px] tabular-nums text-[var(--ds-text-muted)]">
          {formatInr(row.overdueInr)}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <Section title="Overview">
        <div className="space-y-4">
          {isReadOnly && (
            <p role="status" className="text-[13px] text-[var(--ds-text-muted)]">
              Preview only. Changes are not saved.
            </p>
          )}
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <dt className="text-[12px] text-[var(--ds-text-muted)]">Total outstanding</dt>
              <dd className="mt-1 text-[22px] font-semibold tracking-tight tabular-nums text-[var(--ds-text)]">
                {formatInr(summary.totalOutstandingInr)}
              </dd>
            </div>
            <div>
              <dt className="text-[12px] text-[var(--ds-text-muted)]">Upcoming installments</dt>
              <dd className="mt-1 text-[22px] font-semibold tracking-tight tabular-nums text-[var(--ds-text)]">
                {formatInr(summary.upcomingInr)}
              </dd>
            </div>
            <div>
              <dt className="text-[12px] text-[var(--ds-text-muted)]">Overdue</dt>
              <dd className="mt-1 text-[22px] font-semibold tracking-tight tabular-nums text-[var(--ds-danger-text)]">
                {formatInr(summary.overdueInr)}
              </dd>
            </div>
          </dl>

          <div className="grid grid-cols-2 gap-4 border-t border-[var(--ds-border-subtle)] pt-4 text-[13px] sm:grid-cols-4">
            <div>
              <div className="text-[12px] text-[var(--ds-text-muted)]">Current</div>
              <div className="font-mono tabular-nums text-[var(--ds-text)]">
                {formatInr(summary.aging.currentInr)}
              </div>
            </div>
            <div>
              <div className="text-[12px] text-[var(--ds-text-muted)]">1–30 days</div>
              <div className="font-mono tabular-nums text-[var(--ds-text)]">
                {formatInr(summary.aging.days1To30Inr)}
              </div>
            </div>
            <div>
              <div className="text-[12px] text-[var(--ds-text-muted)]">31–60 days</div>
              <div className="font-mono tabular-nums text-[var(--ds-text)]">
                {formatInr(summary.aging.days31To60Inr)}
              </div>
            </div>
            <div>
              <div className="text-[12px] text-[var(--ds-text-muted)]">61+ days</div>
              <div className="font-mono tabular-nums text-[var(--ds-text)]">
                {formatInr(summary.aging.days61PlusInr)}
              </div>
            </div>
          </div>
        </div>
      </Section>

      <Section title="Project balances">
        <Table
          columns={projectColumns}
          rows={summary.byProject}
          rowKey={(r) => r.projectId}
          emptyTitle="No open receivables"
          emptyDescription="Scheduled project installments appear here."
        />
      </Section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Section title="Author balances">
          <Table
            columns={authorColumns}
            rows={summary.byAuthor}
            rowKey={(r) => r.authorId}
            emptyTitle="All balances cleared"
            emptyDescription="Authors with open installments appear here."
          />
        </Section>

        <Section
          title="Reminder policy"
          action={<Status inline tone="neutral" label="Preview only" />}
        >
          <form onSubmit={handleSavePolicy} className="space-y-4">
            <label className="flex items-center gap-2 text-[13px] text-[var(--ds-text)]">
              <input
                type="checkbox"
                disabled={isReadOnly}
                className="size-4 accent-[var(--ds-navy)]"
                checked={remindersEnabled}
                onChange={(e) => setRemindersEnabled(e.target.checked)}
              />
              <span>Queue reminders while balance is open</span>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <Input
                label="Days before due"
                type="number"
                min={0}
                max={30}
                disabled={isReadOnly}
                value={daysBefore}
                onChange={(e) => setDaysBefore(e.target.value)}
              />
              <Input
                label="Overdue repeat (days)"
                type="number"
                min={1}
                max={30}
                disabled={isReadOnly}
                value={repeatDays}
                onChange={(e) => setRepeatDays(e.target.value)}
              />
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] tabular-nums text-[var(--ds-text-muted)]">
                {summary.activeSyntheticReminders.length} queued reminder
                {summary.activeSyntheticReminders.length === 1 ? '' : 's'} · No messages sent
              </span>
              <Button type="submit" size="sm" variant="secondary" disabled={isReadOnly}>
                Save policy
              </Button>
            </div>
          </form>

          {summary.activeSyntheticReminders.length > 0 && (
            <div className="mt-4 divide-y divide-[var(--ds-border-subtle)] border-t border-[var(--ds-border-subtle)] pt-2 text-[12px]">
              {summary.activeSyntheticReminders.map((rem) => (
                <div key={rem.installmentId} className="flex items-center justify-between gap-2 py-2">
                  <div>
                    <span className="font-medium text-[var(--ds-text)]">
                      {projectTitleMap[rem.projectId] ?? rem.projectId}
                    </span>
                    <span className="text-[var(--ds-text-muted)]">
                      {' '}· {rem.label} · {rem.dueDate}
                    </span>
                  </div>
                  <Status
                    inline
                    tone={rem.kind === 'overdue' ? 'danger' : 'warning'}
                    label={formatInr(rem.dueInr)}
                  />
                </div>
              ))}
            </div>
          )}
        </Section>
      </div>

      <Section title="Follow-ups">
        <div className="space-y-4">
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
          <form onSubmit={handleAddFollowUp} className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <Select
              label="Project"
              value={followProjectId}
              onValueChange={setFollowProjectId}
              options={commercial.paymentPlans.map((p) => ({
                value: p.projectId,
                label: projectTitleMap[p.projectId] ?? p.projectId,
              }))}
            />
            <Select
              label="Channel"
              value={channel}
              onValueChange={(v) => setChannel(v as ReceivableFollowUp['channel'])}
              options={[
                { value: 'Phone', label: 'Phone' },
                { value: 'WhatsApp', label: 'WhatsApp' },
                { value: 'Email', label: 'Email' },
                { value: 'Synthetic reminder', label: 'Reminder log' },
              ]}
            />
            <Input
              label="Coordinator"
              disabled={isReadOnly}
              value={coordinator}
              onChange={(e) => setCoordinator(e.target.value)}
            />
            <Input
              label="Next follow-up"
              type="date"
              disabled={isReadOnly}
              value={nextDate}
              onChange={(e) => setNextDate(e.target.value)}
            />
            <Input
              label="Note"
              disabled={isReadOnly}
              placeholder="Summary of author response"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              wrapperClassName="sm:col-span-3"
            />
            <div className="flex items-end">
              <Button type="submit" size="sm" variant="primary" className="w-full" disabled={isReadOnly}>
                Log follow-up
              </Button>
            </div>
          </form>

          <div className="divide-y divide-[var(--ds-border-subtle)]">
            {commercial.followUps.map((f) => (
              <div key={f.id} className="py-2.5 text-[13px]">
                <div className="text-[12px] text-[var(--ds-text-muted)]">
                  {projectTitleMap[f.projectId] ?? f.projectId} · {f.channel} · {f.coordinator} ·{' '}
                  {f.at.slice(0, 10)}
                  {f.nextFollowUpDate ? ` · Next ${f.nextFollowUpDate}` : ''}
                </div>
                <div className="text-[var(--ds-text)]">{f.note}</div>
              </div>
            ))}
          </div>
        </div>
      </Section>
    </div>
  );
}
