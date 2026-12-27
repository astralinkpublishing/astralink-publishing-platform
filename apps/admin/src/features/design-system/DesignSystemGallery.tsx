import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  BookOpen,
  Check,
  Download,
  FileSignature,
  FolderKanban,
  LayoutDashboard,
  Monitor,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
  Search,
  Smartphone,
  Trash2,
  Users,
  Wallet,
} from 'lucide-react';
import {
  ASTRALINK_TOKENS,
  Button,
  Checkbox,
  ContextMenu,
  DashboardPattern,
  Dialog,
  DirectoryPattern,
  DocumentWorkspacePattern,
  EmptyState,
  FormGroupPattern,
  InlineFeedback,
  Input,
  PageHeader,
  Progress,
  RecordWorkspacePattern,
  Section,
  SegmentedProgress,
  Select,
  SkeletonCard,
  SkeletonList,
  Status,
  Switch,
  Table,
  Tabs,
  Textarea,
  ToastBanner,
} from '@/design-system';
import type {
  ButtonActionStatus,
  SegmentedProgressStage,
  StatusTone,
  TableColumn,
} from '@/design-system';
import { cn } from '@/lib/utils';

type SampleRow = {
  id: string;
  title: string;
  author: string;
  stage: string;
  tone: StatusTone;
  status: string;
  amount: string;
};

const SAMPLE_ROWS: SampleRow[] = [
  {
    id: 'PRJ-01',
    title: 'River of Quiet Glass',
    author: 'Aarav Mehta',
    stage: 'Book Draft',
    tone: 'warning',
    status: 'Awaiting author approval',
    amount: '₹24,500',
  },
  {
    id: 'PRJ-02',
    title: 'Notes from Amber Courtyard',
    author: 'Nisha Kulkarni',
    stage: 'ISBN',
    tone: 'info',
    status: 'Awaiting allotment',
    amount: '₹18,000',
  },
  {
    id: 'PRJ-03',
    title: 'Monsoon Atlas',
    author: 'Kabir Sharma',
    stage: 'Publishing',
    tone: 'success',
    status: 'Live',
    amount: '₹42,000',
  },
  {
    id: 'PRJ-04',
    title: 'Letters Before Dawn',
    author: 'Meera Iyer',
    stage: 'Book Cover',
    tone: 'danger',
    status: 'Revisions requested',
    amount: '₹15,000',
  },
];

const LAB_STAGES = [
  { id: 'manuscript', label: 'Manuscript' },
  { id: 'cover', label: 'Book Cover' },
  { id: 'draft', label: 'Book Draft' },
  { id: 'isbn', label: 'ISBN' },
  { id: 'final-approval', label: 'Final Approval' },
  { id: 'publishing', label: 'Publishing' },
] as const;

const SIDEBAR_PREVIEW_ITEMS = [
  { id: 'today', label: 'Today', icon: LayoutDashboard },
  { id: 'authors', label: 'Authors', icon: Users },
  { id: 'projects', label: 'Projects', icon: FolderKanban },
  { id: 'agreements', label: 'Agreements', icon: FileSignature },
  { id: 'books', label: 'Books', icon: BookOpen },
  { id: 'royalties', label: 'Royalties', icon: Wallet },
] as const;

export default function DesignSystemGallery({ onBack }: { onBack?: () => void }) {
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [reducedMotion, setReducedMotion] = useState(false);

  // Interactive button action lifecycle demos
  const [saveStatus, setSaveStatus] = useState<ButtonActionStatus>('idle');
  const [approveStatus, setApproveStatus] = useState<ButtonActionStatus>('idle');
  const [completeStatus, setCompleteStatus] = useState<ButtonActionStatus>('idle');
  const [errorStatus, setErrorStatus] = useState<ButtonActionStatus>('idle');
  const timersRef = useRef<number[]>([]);

  // Form controls state
  const [searchValue, setSearchValue] = useState('');
  const [category, setCategory] = useState('paperback');
  const [notes, setNotes] = useState('');
  const [confirmed, setConfirmed] = useState(true);
  const [portalSync, setPortalSync] = useState(true);

  // Sidebar & navigation preview
  const [previewRail, setPreviewRail] = useState(false);
  const [previewActiveNav, setPreviewActiveNav] = useState<string>('projects');
  const [activeTab, setActiveTab] = useState('overview');
  const [menuEvent, setMenuEvent] = useState('');

  // Segmented progress completion demo
  const [completedCount, setCompletedCount] = useState(2);

  // Table, Skeleton, Dialog, Toast
  const [selectedRowId, setSelectedRowId] = useState<string>('PRJ-01');
  const [tableLoading, setTableLoading] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [toastOpen, setToastOpen] = useState(false);
  const [patternTab, setPatternTab] = useState('directory');

  useEffect(() => {
    return () => {
      for (const t of timersRef.current) window.clearTimeout(t);
    };
  }, []);

  function triggerAction(
    setter: (next: ButtonActionStatus) => void,
    outcome: 'success' | 'error' = 'success',
  ) {
    setter('loading');
    const t1 = window.setTimeout(() => {
      setter(outcome);
      const t2 = window.setTimeout(() => setter('idle'), 2200);
      timersRef.current.push(t2);
    }, 650);
    timersRef.current.push(t1);
  }

  const progressStages: SegmentedProgressStage[] = LAB_STAGES.map((stage, idx) => ({
    id: stage.id,
    label: stage.label,
    state:
      idx < completedCount
        ? 'done'
        : idx === completedCount
          ? idx === 3
            ? 'attention'
            : 'current'
          : 'pending',
  }));

  const currentStageName =
    completedCount < LAB_STAGES.length ? LAB_STAGES[completedCount].label : 'Publishing';

  const columns: TableColumn<SampleRow>[] = [
    {
      key: 'title',
      header: 'Book',
      render: (row) => (
        <div className="min-w-0">
          <div className="font-semibold text-[var(--ds-text)]">{row.title}</div>
          <div className="text-[12px] text-[var(--ds-text-muted)]">
            {row.author} · {row.id}
          </div>
        </div>
      ),
    },
    { key: 'stage', header: 'Stage', render: (row) => row.stage },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <Status tone={row.tone} label={row.status} inline />,
    },
    { key: 'amount', header: 'Royalty', numeric: true, render: (row) => row.amount },
  ];

  const filteredRows = SAMPLE_ROWS.filter((row) => {
    const q = searchValue.trim().toLowerCase();
    if (!q) return true;
    return `${row.title} ${row.author} ${row.id}`.toLowerCase().includes(q);
  });

  return (
    <div
      data-motion={reducedMotion ? 'reduced' : 'enhanced'}
      className="min-h-screen bg-[var(--ds-canvas)] text-[var(--ds-text)]"
    >
      <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        <PageHeader
          kicker="Internal developer lab · Synthetic data"
          title="Astralink Design Lab"
          primaryAction={
            onBack && (
              <Button
                variant="secondary"
                size="sm"
                leadingIcon={<ArrowLeft className="size-4" />}
                onClick={onBack}
              >
                Back to Admin
              </Button>
            )
          }
          secondaryActions={
            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Viewport preview width"
                className="inline-flex rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-0.5"
              >
                <button
                  type="button"
                  aria-pressed={viewport === 'desktop'}
                  onClick={() => setViewport('desktop')}
                  className={cn(
                    'inline-flex min-h-[32px] items-center gap-1.5 rounded-[6px] px-2.5 text-[12px] font-medium transition-colors',
                    viewport === 'desktop'
                      ? 'bg-[var(--ds-navy)] text-white'
                      : 'text-[var(--ds-slate)] hover:text-[var(--ds-text)]',
                  )}
                >
                  <Monitor className="size-3.5" aria-hidden="true" />
                  Desktop
                </button>
                <button
                  type="button"
                  aria-pressed={viewport === 'mobile'}
                  onClick={() => setViewport('mobile')}
                  className={cn(
                    'inline-flex min-h-[32px] items-center gap-1.5 rounded-[6px] px-2.5 text-[12px] font-medium transition-colors',
                    viewport === 'mobile'
                      ? 'bg-[var(--ds-navy)] text-white'
                      : 'text-[var(--ds-slate)] hover:text-[var(--ds-text)]',
                  )}
                >
                  <Smartphone className="size-3.5" aria-hidden="true" />
                  Mobile
                </button>
              </div>
              <Button
                size="sm"
                variant={reducedMotion ? 'primary' : 'secondary'}
                onClick={() => setReducedMotion((v) => !v)}
              >
                {reducedMotion ? 'Reduced motion: On' : 'Reduced motion: Off'}
              </Button>
            </div>
          }
        />

        <div
          className={cn(
            'mx-auto space-y-6 transition-[max-width] duration-[var(--motion-panel)] ease-[var(--ease-standard)]',
            viewport === 'mobile'
              ? 'max-w-[390px] rounded-[var(--radius-panel)] border border-[var(--ds-border-strong)] bg-[var(--ds-canvas)] p-3 shadow-[var(--shadow-panel)]'
              : 'max-w-none',
          )}
        >
          {/* 1. Brand Colors & Semantic Palette */}
          <Section title="Brand colors and surfaces">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {ASTRALINK_TOKENS.colors.map((swatch) => (
                <div
                  key={swatch.token}
                  className="flex flex-col gap-2 rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-3"
                >
                  <div
                    className="h-11 w-full rounded-[var(--radius-control)] border border-black/10"
                    style={{ backgroundColor: swatch.hex }}
                  />
                  <div className="space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-semibold text-[var(--ds-text)]">
                        {swatch.name}
                      </span>
                      <code className="font-mono text-[11px] text-[var(--ds-text-muted)]">
                        {swatch.hex}
                      </code>
                    </div>
                    <p className="text-[12px] text-[var(--ds-text-muted)]">{swatch.role}</p>
                  </div>
                </div>
              ))}
            </div>
          </Section>

          {/* 2. Typography, Spacing & Motion */}
          <Section title="Typography, spacing, and motion">
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="space-y-3 rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-4">
                <p className="font-[Georgia,'Times_New_Roman',serif] text-[30px] leading-tight tracking-[-0.03em] text-[var(--ds-text)]">
                  Today
                </p>
                <p className="text-[24px] font-semibold leading-tight tracking-[-0.025em] text-[var(--ds-text)]">
                  Book production workspace
                </p>
                <p className="text-[18px] font-semibold tracking-[-0.015em] text-[var(--ds-text)]">
                  Section heading
                </p>
                <p className="text-[14px] leading-relaxed text-[var(--ds-text)]">
                  Primary body text set at 14px with calm contrast and generous spacing.
                </p>
                <p className="text-[12px] text-[var(--ds-text-muted)]">
                  Metadata · Tabular currency:{' '}
                  <strong className="font-semibold tabular-nums text-[var(--ds-text)]">
                    ₹1,48,250.00
                  </strong>
                </p>
              </div>

              <div className="space-y-4">
                <div className="space-y-2">
                  <div className="text-[12px] font-semibold text-[var(--ds-slate)]">
                    Spacing rhythm
                  </div>
                  <div className="grid gap-1.5">
                    {ASTRALINK_TOKENS.spacing.map((sp) => (
                      <div key={sp.token} className="flex items-center gap-3 text-[12px]">
                        <code className="w-24 font-mono text-[var(--ds-text-muted)]">
                          {sp.token}
                        </code>
                        <div
                          className="h-2 rounded-full bg-[var(--ds-navy)]"
                          style={{ width: sp.value }}
                        />
                        <span className="tabular-nums text-[var(--ds-text-muted)]">{sp.value}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5 border-t border-[var(--ds-border-subtle)] pt-3">
                  <div className="text-[12px] font-semibold text-[var(--ds-slate)]">
                    Motion scale
                  </div>
                  {ASTRALINK_TOKENS.motion.map((m) => (
                    <div
                      key={m.token}
                      className="flex flex-wrap items-center justify-between gap-2 text-[12px]"
                    >
                      <code className="font-mono text-[var(--ds-navy)]">
                        {m.token} ({m.value})
                      </code>
                      <span className="text-[var(--ds-text-muted)]">{m.usage}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </Section>

          {/* 3. Buttons & Verified Completion States */}
          <Section title="Buttons and action feedback">
            <div className="space-y-5">
              <div className="flex flex-wrap items-center gap-2.5">
                <Button variant="primary">Primary action</Button>
                <Button variant="secondary">Secondary</Button>
                <Button variant="ghost">Ghost</Button>
                <Button variant="destructive" leadingIcon={<Trash2 className="size-4" />}>
                  Delete record
                </Button>
                <Button variant="primary" disabled>
                  Disabled
                </Button>
                <Button variant="secondary" size="sm">
                  Small
                </Button>
                <Button variant="secondary" size="lg">
                  Large
                </Button>
              </div>

              <div className="space-y-2 border-t border-[var(--ds-border-subtle)] pt-4">
                <div className="text-[12px] font-semibold text-[var(--ds-slate)]">
                  Interactive lifecycle states (green appears only after verified completion)
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <Button
                    variant="primary"
                    status={saveStatus}
                    loadingLabel="Saving…"
                    successLabel="Saved"
                    onClick={() => triggerAction(setSaveStatus, 'success')}
                  >
                    Save
                  </Button>
                  <Button
                    variant="primary"
                    status={approveStatus}
                    loadingLabel="Approving…"
                    successLabel="Approved"
                    onClick={() => triggerAction(setApproveStatus, 'success')}
                  >
                    Approve
                  </Button>
                  <Button
                    variant="secondary"
                    status={completeStatus}
                    loadingLabel="Completing…"
                    successLabel="Completed"
                    onClick={() => triggerAction(setCompleteStatus, 'success')}
                  >
                    Complete stage
                  </Button>
                  <Button
                    variant="secondary"
                    status={errorStatus}
                    loadingLabel="Submitting…"
                    errorLabel="Retry save"
                    onClick={() => triggerAction(setErrorStatus, 'error')}
                  >
                    Simulate failure
                  </Button>
                </div>
              </div>
            </div>
          </Section>

          {/* 4. Form Controls */}
          <Section title="Form controls">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Input
                label="Book title"
                placeholder="Enter manuscript title"
                value={searchValue}
                onChange={(e) => setSearchValue(e.target.value)}
                leadingIcon={<Search className="size-4" />}
                hint="Filters the sample table below."
              />
              <Select
                label="Edition format"
                value={category}
                onValueChange={setCategory}
                options={[
                  { value: 'paperback', label: 'Paperback' },
                  { value: 'hardcover', label: 'Hardcover' },
                  { value: 'ebook', label: 'eBook' },
                ]}
              />
              <Input
                label="ISBN-13"
                defaultValue="978-93-1234"
                error="Enter a valid 13-digit ISBN starting with 978 or 979."
              />
              <Textarea
                label="Editorial note"
                placeholder="Add concise production instructions"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={2}
              />
              <Checkbox
                label="Author approved final proof"
                description="Locks interior file revisions before ISBN registration."
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              <Switch
                label="Sync status with Author Portal"
                description="Publishes approved stage milestones to the author."
                checked={portalSync}
                onCheckedChange={setPortalSync}
              />
            </div>
          </Section>

          {/* 5. Segmented Progress & Status Indicators */}
          <Section
            title="Segmented progress and status indicators"
            action={
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  leadingIcon={<RotateCcw className="size-3.5" />}
                  onClick={() => setCompletedCount(0)}
                >
                  Reset
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={completedCount >= LAB_STAGES.length}
                  leadingIcon={<Check className="size-3.5" />}
                  onClick={() => setCompletedCount((c) => Math.min(LAB_STAGES.length, c + 1))}
                >
                  {completedCount >= LAB_STAGES.length ? 'All complete' : 'Complete next stage'}
                </Button>
              </div>
            }
          >
            <div className="space-y-6">
              <SegmentedProgress
                ariaLabel="Sample book production progress"
                currentStageLabel={currentStageName}
                completionLabel="All production stages complete"
                stages={progressStages}
                showCheckmarks
                onSelectStage={(stageId) => {
                  const idx = LAB_STAGES.findIndex((s) => s.id === stageId);
                  if (idx >= 0) setCompletedCount(idx + 1);
                }}
              />

              <Progress
                label="Linear progress"
                value={Math.round((completedCount / LAB_STAGES.length) * 100)}
                tone={completedCount === LAB_STAGES.length ? 'success' : 'navy'}
              />

              <div className="flex flex-wrap items-center gap-2 border-t border-[var(--ds-border-subtle)] pt-4">
                <Status tone="neutral" label="Pending" />
                <Status tone="info" label="In review" />
                <Status tone="warning" label="Awaiting approval" />
                <Status tone="success" label="Completed" />
                <Status tone="danger" label="Action required" />
                <Status tone="blocked" label="On hold" />
              </div>
            </div>
          </Section>

          {/* 6. Sidebar, Tabs & Context Menu */}
          <Section title="Sidebar, tabs, and contextual menus">
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[auto_minmax(0,1fr)]">
              <div
                className={cn(
                  'rounded-[var(--radius-control-lg)] border border-[var(--ds-sidebar-border)] bg-[var(--ds-sidebar-bg)] p-2.5 transition-[width] duration-[var(--motion-base)] ease-[var(--ease-standard)]',
                  previewRail ? 'w-[58px]' : 'w-[224px]',
                )}
              >
                <div className="mb-2 flex items-center justify-between px-1">
                  {!previewRail && (
                    <span className="text-[12px] font-semibold text-[var(--ds-text)]">
                      Workspace
                    </span>
                  )}
                  <button
                    type="button"
                    aria-label={previewRail ? 'Expand preview sidebar' : 'Collapse preview sidebar'}
                    onClick={() => setPreviewRail((v) => !v)}
                    className="ds-focusable inline-flex size-8 items-center justify-center rounded-[var(--radius-control)] text-[var(--ds-slate)] hover:bg-[var(--ds-sidebar-hover)]"
                  >
                    {previewRail ? (
                      <PanelLeftOpen className="size-4" />
                    ) : (
                      <PanelLeftClose className="size-4" />
                    )}
                  </button>
                </div>
                <div className="grid gap-0.5">
                  {SIDEBAR_PREVIEW_ITEMS.map((item) => {
                    const Icon = item.icon;
                    const active = previewActiveNav === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        title={item.label}
                        onClick={() => setPreviewActiveNav(item.id)}
                        className={cn(
                          'ds-focusable relative flex min-h-[36px] items-center gap-2.5 rounded-[var(--radius-control)] px-2.5 text-[13px] transition-colors duration-[var(--motion-fast)]',
                          previewRail && 'justify-center px-0',
                          active
                            ? 'bg-[var(--ds-sidebar-active)] font-semibold text-[var(--ds-text)]'
                            : 'text-[var(--ds-sidebar-ink)] hover:bg-[var(--ds-sidebar-hover)]',
                        )}
                      >
                        {active && (
                          <span
                            aria-hidden="true"
                            className="absolute left-0.5 top-2 bottom-2 w-[2.5px] rounded-full bg-[var(--ds-navy)]"
                          />
                        )}
                        <Icon
                          className={cn(
                            'size-4 shrink-0',
                            active ? 'text-[var(--ds-navy)]' : 'text-[var(--ds-slate)]',
                          )}
                          aria-hidden="true"
                        />
                        {!previewRail && <span className="truncate">{item.label}</span>}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-4 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <Tabs
                    value={activeTab}
                    onValueChange={setActiveTab}
                    items={[
                      { value: 'overview', label: 'Overview', content: null },
                      { value: 'statements', label: 'Statements', count: 4, content: null },
                      { value: 'payouts', label: 'Payouts', content: null },
                    ]}
                  />
                  <ContextMenu
                    ariaLabel="Record actions"
                    items={[
                      {
                        id: 'download',
                        label: 'Download voucher',
                        icon: <Download className="size-3.5" />,
                        onSelect: () => setMenuEvent('Selected: Download voucher'),
                      },
                      {
                        id: 'notify',
                        label: 'Notify author',
                        icon: <Bell className="size-3.5" />,
                        onSelect: () => setMenuEvent('Selected: Notify author'),
                      },
                      {
                        id: 'archive',
                        label: 'Archive record',
                        icon: <Trash2 className="size-3.5" />,
                        destructive: true,
                        dividerBefore: true,
                        onSelect: () => setMenuEvent('Selected: Archive record'),
                      },
                    ]}
                  />
                </div>
                {menuEvent && (
                  <InlineFeedback
                    tone="info"
                    message={menuEvent}
                    onDismiss={() => setMenuEvent('')}
                  />
                )}
              </div>
            </div>
          </Section>

          {/* 7. Tables, Skeletons & Empty States */}
          <Section
            title="Tables, skeletons, and empty states"
            action={
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setTableLoading((v) => !v)}
              >
                {tableLoading ? 'Show records' : 'Preview loading'}
              </Button>
            }
          >
            <div className="space-y-4">
              <Table
                caption="Sample publishing records"
                columns={columns}
                rows={filteredRows}
                rowKey={(row) => row.id}
                loading={tableLoading}
                selectedRowKey={selectedRowId}
                onRowClick={(row) => setSelectedRowId(row.id)}
                emptyTitle="No matching books"
                emptyDescription="Clear the search filter to show sample records."
              />
              {tableLoading && (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <SkeletonCard />
                  <SkeletonList rows={3} />
                </div>
              )}
              <EmptyState
                icon={<BookOpen className="size-4" />}
                title="No royalty statements for this period"
                description="Recorded channel sales for this book will appear here."
                action={
                  <Button size="sm" variant="primary" onClick={() => setToastOpen(true)}>
                    New statement
                  </Button>
                }
              />
            </div>
          </Section>

          {/* 8. Dialogs, Inline Feedback & Toast */}
          <Section
            title="Dialogs and notifications"
            action={
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="secondary" onClick={() => setToastOpen(true)}>
                  Show toast
                </Button>
                <Button size="sm" variant="primary" onClick={() => setDialogOpen(true)}>
                  Open confirmation dialog
                </Button>
              </div>
            }
          >
            <div className="grid gap-3">
              <InlineFeedback
                tone="success"
                message="Royalty statement saved and synchronized with Author Portal."
              />
              <InlineFeedback
                tone="warning"
                message="Bank verification is pending before payout settlement."
              />
              <InlineFeedback
                tone="danger"
                message="ISBN-13 checksum failed. Enter the 13-digit number from the allotment letter."
              />
            </div>
          </Section>

          {/* 9. Master Page Patterns */}
          <Section title="Master page patterns">
            <Tabs
              value={patternTab}
              onValueChange={setPatternTab}
              items={[
                {
                  value: 'directory',
                  label: 'Directory',
                  content: (
                    <DirectoryPattern
                      toolbar={
                        <>
                          <Input
                            aria-label="Filter directory"
                            placeholder="Search records…"
                            wrapperClassName="w-full sm:w-64"
                          />
                          <Button size="sm" variant="primary">
                            Add record
                          </Button>
                        </>
                      }
                    >
                      <Table
                        columns={columns}
                        rows={SAMPLE_ROWS.slice(0, 2)}
                        rowKey={(r) => r.id}
                      />
                    </DirectoryPattern>
                  ),
                },
                {
                  value: 'record',
                  label: 'Record Workspace',
                  content: (
                    <RecordWorkspacePattern
                      header={
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <h3 className="text-[18px] font-semibold text-[var(--ds-text)]">
                              River of Quiet Glass
                            </h3>
                            <p className="text-[13px] text-[var(--ds-text-muted)]">
                              Aarav Mehta · Paperback · Standard Plan
                            </p>
                          </div>
                          <Status tone="warning" label="Awaiting approval" />
                        </div>
                      }
                      progress={
                        <SegmentedProgress
                          ariaLabel="Record pattern progress"
                          stages={progressStages}
                          currentStageLabel={currentStageName}
                        />
                      }
                    >
                      <InlineFeedback
                        tone="info"
                        message="Stage workspace content renders full-width below the progress bar."
                      />
                    </RecordWorkspacePattern>
                  ),
                },
                {
                  value: 'document',
                  label: 'Document Workspace',
                  content: (
                    <DocumentWorkspacePattern
                      document={
                        <div className="space-y-2">
                          <h3 className="text-[16px] font-semibold text-[var(--ds-text)]">
                            Publishing Agreement — Schedule A
                          </h3>
                          <p className="text-[13px] leading-relaxed text-[var(--ds-slate)]">
                            Canonical read-only document pane with high readability and restrained
                            chrome.
                          </p>
                        </div>
                      }
                      sidebar={
                        <>
                          <Status tone="info" label="Awaiting signature" />
                          <Button variant="primary" size="sm">
                            Approve &amp; counter-sign
                          </Button>
                          <Button variant="secondary" size="sm">
                            Download A4 PDF
                          </Button>
                        </>
                      }
                    />
                  ),
                },
                {
                  value: 'dashboard',
                  label: 'Dashboard',
                  content: (
                    <DashboardPattern
                      summary={
                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                          {[
                            { label: 'Active books', value: '12' },
                            { label: 'Pending approvals', value: '4' },
                            { label: 'Due today', value: '3' },
                            { label: 'Pending royalty', value: '₹38,400' },
                          ].map((kpi) => (
                            <div
                              key={kpi.label}
                              className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-3.5"
                            >
                              <div className="text-[12px] text-[var(--ds-text-muted)]">
                                {kpi.label}
                              </div>
                              <div className="mt-1 text-[20px] font-semibold tabular-nums text-[var(--ds-text)]">
                                {kpi.value}
                              </div>
                            </div>
                          ))}
                        </div>
                      }
                      primary={
                        <Table
                          columns={columns}
                          rows={SAMPLE_ROWS.slice(0, 2)}
                          rowKey={(r) => r.id}
                        />
                      }
                    />
                  ),
                },
                {
                  value: 'form',
                  label: 'Form Group',
                  content: (
                    <FormGroupPattern
                      title="Payout details"
                      actions={
                        <>
                          <Button size="sm" variant="ghost">
                            Cancel
                          </Button>
                          <Button size="sm" variant="primary">
                            Save changes
                          </Button>
                        </>
                      }
                    >
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <Input label="Account holder" defaultValue="Aarav Mehta" />
                        <Input label="IFSC code" defaultValue="HDFC0001248" />
                      </div>
                    </FormGroupPattern>
                  ),
                },
              ]}
            />
          </Section>
        </div>
      </div>

      <Dialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        title="Confirm final approval"
        description="Approving this stage locks the current manuscript file and advances production."
        footer={
          <>
            <Button variant="ghost" onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setDialogOpen(false);
                setToastOpen(true);
              }}
            >
              Approve
            </Button>
          </>
        }
      >
        <p className="text-[13px] leading-relaxed text-[var(--ds-slate)]">
          This preview dialog never mutates production records.
        </p>
      </Dialog>

      <ToastBanner
        visible={toastOpen}
        tone="success"
        title="Action recorded"
        message="Preview notification dismissed automatically or via close button."
        onDismiss={() => setToastOpen(false)}
      />
    </div>
  );
}
