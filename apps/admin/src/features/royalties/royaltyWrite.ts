import type { RoyaltyState, Statement, Settlement, SettlementBatch } from './royaltyModel';

export type LedgerPatch = {
  statements: Statement[];
  events: (Settlement & {batch?: SettlementBatch})[];
};

// The existing editors produce a proposed state. Send only the operation and reviewed inputs.
export function royaltyWrite(previous: RoyaltyState, proposed: RoyaltyState) {
  const before = new Map(previous.statements.map(row => [row.id,row]));
  const changed = proposed.statements.filter(row => before.get(row.id) !== row);
  const row = changed[0];
  if (!row || changed.some(item => item.authorId !== row.authorId)) throw Error('Review one author at a time.');
  const old = before.get(row.id);
  const audit = row.auditTrail?.at(-1);
  const batch = (proposed.settlementBatches?.length ?? 0) > (previous.settlementBatches?.length ?? 0)
    ? proposed.settlementBatches?.at(-1) : undefined;
  const event = proposed.events.length > previous.events.length ? proposed.events.at(-1) : undefined;
  const action = !old ? 'create' : batch ? 'batch' : event?.action === 'reversed' ? 'reverse'
    : event ? 'settle' : old.status !== row.status ? 'process' : audit?.action === 'published' ? 'publish' : 'edit';
  const expected = changed.flatMap(item => {
    const stored = before.get(item.id);
    return stored ? [{id:stored.id, amount:stored.amount, status:stored.status, revision:stored.revision ?? 0}] : [];
  });
  const input = {
    projectId:row.projectId, editionId:row.editionId, period:row.period, channel:row.channel,
    reportRef:row.reportRef, paperbackQty:row.paperbackQty, paperbackRate:row.paperbackRate,
    ebookQty:row.ebookQty, ebookRate:row.ebookRate, royaltyRateLabel:row.royaltyRateLabel,
    notes:batch ? batch.notes : row.notes, reviewed:action==='create', publishToAuthor:row.publishedToAuthor===true,
    reason:event?.reason ?? audit?.note, reference:event?.reference, paymentDate:event?.paymentDate,
    confirmed:event?.action==='settled', proposedId:row.id, batchId:batch?.id,
  };
  return {authorId:row.authorId, body:{action, expected, input}};
}

export function applyLedgerPatch(state:RoyaltyState, patch:LedgerPatch):RoyaltyState {
  const changes = new Map(patch.statements.map(item=>[item.id,item]));
  const statements = state.statements.map(item=>{
    const replacement = changes.get(item.id);
    changes.delete(item.id);
    return replacement ?? item;
  });
  return {...state, statements:[...statements,...changes.values()], events:[...state.events,...patch.events],
    settlementBatches:[...(state.settlementBatches??[]),...patch.events.flatMap(e=>e.batch?[e.batch]:[])]};
}
