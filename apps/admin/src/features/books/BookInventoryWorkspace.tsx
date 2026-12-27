import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  History,
  Printer,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import {
  Button,
  Checkbox,
  Dialog,
  EmptyState,
  InlineFeedback,
  Input,
  Section,
  Select,
  Status,
} from '../../design-system';
import type { StatusTone } from '../../design-system';
import type { AuthorRef, ProjectState } from '../projects/projectModel';
import { addPrintRun, advancePrint } from './distributionModel';
import type { OpsState, PrintRun } from './distributionModel';
import {
  computeEditionPhysicalInventory,
  recordStockAdjustment,
} from './catalogueModel';
import type {
  BooksCatalogueExtensionState,
  EditionInventorySnapshot,
} from './catalogueModel';

export interface BookInventoryWorkspaceProps {
  projects: ProjectState;
  authors: readonly AuthorRef[];
  ops: OpsState;
  ext: BooksCatalogueExtensionState;
  defaultActor: string;
  previewMode?: boolean;
  onOpsChange: (next: OpsState) => void | Promise<void>;
  onExtChange: (next: BooksCatalogueExtensionState) => void;
  onOpenBook: (bookId: string) => void;
}

function runStatusBadge(state: PrintRun['state']): { label: string; tone: StatusTone } {
  switch (state) {
    case 'ordered':
      return { label: 'Ordered', tone: 'info' };
    case 'in_production':
      return { label: 'In production', tone: 'warning' };
    case 'inspection':
      return { label: 'Quality inspection', tone: 'warning' };
    case 'completed':
      return { label: 'Completed', tone: 'success' };
  }
}

function nextRunActionLabel(state: PrintRun['state']): string {
  switch (state) {
    case 'ordered':
      return 'Start production';
    case 'in_production':
      return 'Move to QC';
    case 'inspection':
      return 'Pass QC & stock';
    case 'completed':
      return 'Completed';
  }
}

export function BookInventoryWorkspace({
  projects,
  authors,
  ops,
  ext,
  defaultActor,
  previewMode = true,
  onOpsChange,
  onExtChange,
  onOpenBook,
}: BookInventoryWorkspaceProps) {
  const [query, setQuery] = useState('');
  const [stockFilter, setStockFilter] = useState<'all' | 'low' | 'in_stock'>('all');
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'danger'; message: string } | null>(
    null,
  );

  // Reprint dialog
  const [reprintTarget, setReprintTarget] = useState<EditionInventorySnapshot | null>(null);
  const [reprintQty, setReprintQty] = useState('100');
  const [reprintConfirmed, setReprintConfirmed] = useState(false);

  // Adjustment dialog
  const [adjustTarget, setAdjustTarget] = useState<EditionInventorySnapshot | null>(null);
  const [adjustDelta, setAdjustDelta] = useState('');
  const [adjustReason, setAdjustReason] = useState('');

  // History dialog
  const [historyTarget, setHistoryTarget] = useState<EditionInventorySnapshot | null>(null);

  const inventoryRows = useMemo(() => {
    const list: EditionInventorySnapshot[] = [];
    for (const project of projects) {
      if (project.state === 'archived' && !project.publishedDemo) continue;
      const authorName =
        authors.find((a) => a.id === project.authorId)?.name ?? project.authorId;
      for (const ed of project.editions) {
        if (ed.format === 'ebook') continue;
        const snap = computeEditionPhysicalInventory(
          project,
          ed,
          ops,
          ext.adjustments,
          authorName,
          ext.lowStockThreshold,
        );
        if (snap) list.push(snap);
      }
    }
    return list;
  }, [projects, authors, ops, ext.adjustments, ext.lowStockThreshold]);

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return inventoryRows.filter((row) => {
      if (stockFilter === 'low' && !row.lowStock) return false;
      if (stockFilter === 'in_stock' && row.availableQuantity <= 0) return false;
      if (!q) return true;
      return `${row.bookTitle} ${row.authorName} ${row.bookId} ${row.formatLabel} ${row.isbn ?? ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [inventoryRows, query, stockFilter]);

  const totals = useMemo(() => {
    return inventoryRows.reduce(
      (acc, row) => ({
        physical: acc.physical + row.physicalStock,
        reserved: acc.reserved + row.reservedQuantity,
        available: acc.available + row.availableQuantity,
        lowCount: acc.lowCount + (row.lowStock ? 1 : 0),
      }),
      { physical: 0, reserved: 0, available: 0, lowCount: 0 },
    );
  }, [inventoryRows]);

  const activeRuns = useMemo(() => {
    return [...ops.runs].sort((a, b) => b.at.localeCompare(a.at));
  }, [ops.runs]);

  const handleCreateReprint = async () => {
    if (!reprintTarget) return;
    const project = projects.find((p) => p.id === reprintTarget.projectId);
    if (!project) return;
    try {
      const nextOps = addPrintRun(
        ops,
        project,
        reprintTarget.editionId,
        Number(reprintQty),
        reprintConfirmed,
        new Date().toISOString(),
      );
      await onOpsChange(nextOps);
      setFeedback({
        tone: 'success',
        message: `Print run ordered for ${reprintTarget.bookTitle} (${reprintQty} copies).`,
      });
      setReprintTarget(null);
      setReprintConfirmed(false);
    } catch (err) {
      setFeedback({
        tone: 'danger',
        message: err instanceof Error ? err.message : 'Unable to create print run.',
      });
    }
  };

  const handleAdvanceRun = async (run: PrintRun) => {
    const project = projects.find((p) => p.id === run.projectId);
    if (!project) return;
    try {
      const nextOps = advancePrint(ops, project, run.id, new Date().toISOString());
      await onOpsChange(nextOps);
      setFeedback({
        tone: 'success',
        message: `Print run ${run.id} advanced.`,
      });
    } catch (err) {
      setFeedback({
        tone: 'danger',
        message: err instanceof Error ? err.message : 'Unable to advance print run.',
      });
    }
  };

  const handleApplyAdjustment = () => {
    if (!previewMode || !adjustTarget) return;
    try {
      const nextExt = recordStockAdjustment(ext, adjustTarget.physicalStock, {
        projectId: adjustTarget.projectId,
        editionId: adjustTarget.editionId,
        delta: Number(adjustDelta),
        reason: adjustReason,
        actor: defaultActor,
        at: new Date().toISOString(),
      });
      onExtChange(nextExt);
      setFeedback({
        tone: 'success',
        message: `Stock adjusted for ${adjustTarget.bookTitle}.`,
      });
      setAdjustTarget(null);
      setAdjustDelta('');
      setAdjustReason('');
    } catch (err) {
      setFeedback({
        tone: 'danger',
        message: err instanceof Error ? err.message : 'Unable to record stock adjustment.',
      });
    }
  };

  return (
    <div className="space-y-6">
      {!previewMode&&<p role="status" className="rounded-lg border border-[var(--ds-border)] p-3 text-sm text-[var(--ds-text-muted)]">These counts cover recorded print runs only. Store stock may differ.</p>}
      {feedback && (
        <InlineFeedback
          tone={feedback.tone}
          message={feedback.message}
        />
      )}

      {/* Flat KPI summary */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-4 py-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
            Physical stock
          </div>
          <div className="mt-1 text-[22px] font-bold tabular-nums text-[var(--ds-text)]">
            {totals.physical.toLocaleString('en-IN')}
          </div>
        </div>
        <div className="rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-4 py-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
            Reserved
          </div>
          <div className="mt-1 text-[22px] font-bold tabular-nums text-[var(--ds-text)]">
            {totals.reserved.toLocaleString('en-IN')}
          </div>
        </div>
        <div className="rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-4 py-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
            Available
          </div>
          <div className="mt-1 text-[22px] font-bold tabular-nums text-[var(--ds-navy)]">
            {totals.available.toLocaleString('en-IN')}
          </div>
        </div>
        <div className="rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-4 py-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
            Low stock editions
          </div>
          <div className="mt-1 text-[22px] font-bold tabular-nums text-[var(--ds-copper)]">
            {totals.lowCount}
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="w-full max-w-[300px]">
          <Input
            aria-label="Search inventory"
            placeholder="Search book, edition, author, or ISBN"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            leadingIcon={<Search className="size-4" />}
          />
        </div>
        <div className="w-[175px]">
          <Select
            aria-label="Filter inventory status"
            value={stockFilter}
            onValueChange={(v) => setStockFilter(v as 'all' | 'low' | 'in_stock')}
            options={[
              { value: 'all', label: 'All print editions' },
              { value: 'low', label: 'Low stock only' },
              { value: 'in_stock', label: 'Available > 0' },
            ]}
          />
        </div>
      </div>

      {/* Shared physical inventory table */}
      {filteredRows.length === 0 ? (
        <EmptyState
          title="No print editions found"
          description="Physical inventory tracks Paperback and Hardcover editions only; eBooks are excluded."
        />
      ) : (
        <div className="overflow-x-auto rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)]">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead>
              <tr className="border-b border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-slate)]">
                <th className="px-4 py-3">Book & Edition</th>
                <th className="px-4 py-3 text-right">Physical</th>
                <th className="px-4 py-3 text-right">Reserved</th>
                <th className="px-4 py-3 text-right">Available</th>
                <th className="px-4 py-3 text-right">In print</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--ds-border-subtle)]">
              {filteredRows.map((row) => (
                <tr
                  key={`${row.projectId}:${row.editionId}`}
                  className="hover:bg-[var(--ds-surface-hover)]"
                >
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => onOpenBook(row.bookId)}
                      className="text-left font-semibold text-[var(--ds-text)] hover:text-[var(--ds-navy)]"
                    >
                      {row.bookTitle}
                    </button>
                    <div className="text-[12px] text-[var(--ds-text-muted)]">
                      {row.formatLabel} · {row.language} ·{' '}
                      <span className="tabular-nums">{row.isbn ?? row.editionId}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums text-[var(--ds-text)]">
                    {row.physicalStock}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-[var(--ds-text-secondary)]">
                    {row.reservedQuantity}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums text-[var(--ds-navy)]">
                    {row.availableQuantity}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-[var(--ds-text-muted)]">
                    {row.incomingPrintQuantity > 0 ? `+${row.incomingPrintQuantity}` : '—'}
                  </td>
                  <td className="px-4 py-3">
                    {row.lowStock ? (
                      <Status label="Low stock" tone="warning" />
                    ) : (
                      <Status label="In stock" tone="success" />
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                      <Button
                        size="sm"
                        variant="secondary"
                        leadingIcon={<Printer className="size-3.5" />}
                        onClick={() => {
                          setReprintTarget(row);
                          setReprintQty('100');
                          setReprintConfirmed(false);
                        }}
                      >
                        Reprint
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        leadingIcon={<SlidersHorizontal className="size-3.5" />}
                        disabled={!previewMode}
                        onClick={() => {
                          setAdjustTarget(row);
                          setAdjustDelta('');
                          setAdjustReason('');
                        }}
                      >
                        Adjust
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        leadingIcon={<History className="size-3.5" />}
                        disabled={!previewMode}
                        onClick={() => setHistoryTarget(row)}
                      >
                        History
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Print Runs & Quality Verification */}
      <Section title="Print Runs & Quality Verification">
        {activeRuns.length === 0 ? (
          <EmptyState
            title="No print runs recorded"
            description="Request a print run on any eligible print edition above."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-b border-[var(--ds-border)] text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-slate)]">
                  <th className="py-2.5 pr-4">Run ID</th>
                  <th className="py-2.5 px-3">Book & Edition</th>
                  <th className="py-2.5 px-3 text-right">Quantity</th>
                  <th className="py-2.5 px-3">Stage</th>
                  <th className="py-2.5 pl-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--ds-border-subtle)]">
                {activeRuns.map((run) => {
                  const project = projects.find((p) => p.id === run.projectId);
                  const badge = runStatusBadge(run.state);
                  return (
                    <tr key={run.id}>
                      <td className="py-3 pr-4 font-medium tabular-nums text-[var(--ds-text)]">
                        {run.id}
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-medium text-[var(--ds-text)]">
                          {project?.title ?? run.projectId}
                        </div>
                        <div className="text-[11px] tabular-nums text-[var(--ds-text-muted)]">
                          {run.editionId}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-semibold tabular-nums">
                        {run.quantity}
                      </td>
                      <td className="py-3 px-3">
                        <Status label={badge.label} tone={badge.tone} />
                      </td>
                      <td className="py-3 pl-3 text-right">
                        {run.state !== 'completed' ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            trailingIcon={<ArrowRight className="size-3.5" />}
                            onClick={() => handleAdvanceRun(run)}
                          >
                            {nextRunActionLabel(run.state)}
                          </Button>
                        ) : (
                          <span className="text-[12px] text-[var(--ds-text-muted)]">Stocked</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      {/* Reprint Dialog */}
      <Dialog
        open={Boolean(reprintTarget)}
        onOpenChange={(open) => {
          if (!open) setReprintTarget(null);
        }}
        title="Request Print Run"
        description={
          reprintTarget
            ? `${reprintTarget.bookTitle} · ${reprintTarget.formatLabel} (${reprintTarget.language})`
            : undefined
        }
        footer={
          <>
            <Button size="sm" variant="secondary" onClick={() => setReprintTarget(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={!reprintTarget?.evidenceValid || !reprintConfirmed}
              onClick={handleCreateReprint}
            >
              Order print run
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {reprintTarget && !reprintTarget.evidenceValid && (
            <div className="flex items-start gap-2 rounded-[var(--radius-control)] border border-[var(--ds-danger-border)] bg-[var(--ds-danger-bg)] p-3 text-[12px] text-[var(--ds-danger-text)]">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>
                Approved print cover, interior proof, final manuscript, and verified ISBN are required before ordering a print run.
              </span>
            </div>
          )}
          <Input
            label="Print quantity"
            type="number"
            min={1}
            max={100000}
            value={reprintQty}
            onChange={(e) => setReprintQty(e.target.value)}
          />
          <Checkbox
            label="Proof files and print specifications verified"
            checked={reprintConfirmed}
            onChange={(e) => setReprintConfirmed(e.target.checked)}
          />
        </div>
      </Dialog>

      {/* Adjust Stock Dialog */}
      <Dialog
        open={Boolean(adjustTarget)}
        onOpenChange={(open) => {
          if (!open) setAdjustTarget(null);
        }}
        title="Adjust Stock"
        description={
          adjustTarget
            ? `${adjustTarget.bookTitle} · Current physical stock: ${adjustTarget.physicalStock}`
            : undefined
        }
        footer={
          <>
            <Button size="sm" variant="secondary" onClick={() => setAdjustTarget(null)}>
              Cancel
            </Button>
            <Button size="sm" variant="primary" onClick={handleApplyAdjustment}>
              Record adjustment
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input
            label="Quantity change"
            hint="Use positive values to add verified stock or negative values to deduct damaged/lost units."
            type="number"
            placeholder="e.g. 20 or -5"
            value={adjustDelta}
            onChange={(e) => setAdjustDelta(e.target.value)}
          />
          <Input
            label="Reason"
            placeholder="Warehouse count reconciliation or damaged copies"
            value={adjustReason}
            onChange={(e) => setAdjustReason(e.target.value)}
          />
        </div>
      </Dialog>

      {/* Movement History Dialog */}
      <Dialog
        open={Boolean(historyTarget)}
        onOpenChange={(open) => {
          if (!open) setHistoryTarget(null);
        }}
        title="Stock Movement History"
        description={
          historyTarget
            ? `${historyTarget.bookTitle} · ${historyTarget.formatLabel} (${historyTarget.editionId})`
            : undefined
        }
        maxWidth="lg"
        footer={
          <Button size="sm" variant="secondary" onClick={() => setHistoryTarget(null)}>
            Close
          </Button>
        }
      >
        {historyTarget && historyTarget.movements.length === 0 ? (
          <p className="text-[13px] text-[var(--ds-text-muted)]">
            No stock movements recorded yet.
          </p>
        ) : (
          <div className="divide-y divide-[var(--ds-border-subtle)] max-h-[360px] overflow-y-auto">
            {historyTarget?.movements.map((m) => (
              <div key={m.id} className="flex items-center justify-between gap-3 py-2.5 text-[13px]">
                <div className="min-w-0">
                  <div className="font-medium text-[var(--ds-text)]">{m.label}</div>
                  <div className="text-[11px] text-[var(--ds-text-muted)]">
                    {m.reference} · {m.at.slice(0, 10)}
                  </div>
                </div>
                <span
                  className={
                    m.delta > 0
                      ? 'font-semibold tabular-nums text-[var(--ds-success-text)]'
                      : m.delta < 0
                        ? 'font-semibold tabular-nums text-[var(--ds-copper)]'
                        : 'tabular-nums text-[var(--ds-text-muted)]'
                  }
                >
                  {m.delta > 0 ? `+${m.delta}` : m.delta === 0 ? '—' : m.delta}
                </span>
              </div>
            ))}
          </div>
        )}
      </Dialog>
    </div>
  );
}
