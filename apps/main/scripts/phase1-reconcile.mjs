// Offline, read-only. Input format and evidence requirements are in docs/PHASE_1.md.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const kinds = ['accounts', 'claims', 'orders', 'invoices'];
export function exceptions(snapshot) {
  const findings = [];
  const index = {};
  for (const kind of kinds) {
    assert.ok(Array.isArray(snapshot[kind]), 'Missing array: ' + kind);
    index[kind] = new Map();
    for (const row of snapshot[kind]) {
      assert.ok(typeof row.id === 'string' && row.id.trim(), 'Missing record ID in ' + kind);
      if (index[kind].has(row.id)) findings.push({kind, id: row.id, issue:'duplicate-record'});
      index[kind].set(row.id,row);
    }
  }
  const owners = new Map();
  const customers = new Map();
  for (const kind of ['claims','orders','invoices']) {
    for (const row of snapshot[kind]) {
      const record = issue => findings.push({kind,id:row.id,issue});
      if (!index.accounts.has(row.uid)) record('unknown-owner');
      if (kind === 'claims') {
        if (row.status !== 'active') record('unresolved-identity-claim');
        if (!row.customerId) { record('missing-customer'); continue; }
        if (owners.has(row.customerId) && owners.get(row.customerId) !== row.uid) record('conflicting-customer-owner');
        if (customers.has(row.uid) && customers.get(row.uid) !== row.customerId) record('conflicting-uid-binding');
        owners.set(row.customerId,row.uid);
        customers.set(row.uid,row.customerId);
      }
      if (kind === 'invoices') {
        const order = index.orders.get(row.orderId);
        if (!order) record('orphan-invoice');
        else if (order.uid !== row.uid) record('invoice-owner-mismatch');
      }
      if (kind !== 'claims' && row.verified !== true) record('unverified-financial-link');
    }
  }
  return findings;
}
if (process.argv[2] === '--self-test') {
  const result = exceptions({accounts:[{id:'a'},{id:'b'}],claims:[
    {id:'first',uid:'a',customerId:'c',status:'active'},
    {id:'second',uid:'b',customerId:'c',status:'pending'}],
    orders:[{id:'o',uid:'a',verified:true}],
    invoices:[{id:'i',uid:'b',orderId:'o',verified:false},{id:'j',uid:'unknown',orderId:'missing',verified:true}]});
  assert.deepEqual(result.map(r=>r.issue),['unresolved-identity-claim','conflicting-customer-owner','invoice-owner-mismatch','unverified-financial-link','unknown-owner','orphan-invoice']);
  console.log('Offline reconciliation fixture passed');
} else {
  const snapshot = JSON.parse(readFileSync(process.argv[2], 'utf8'));
  console.log(JSON.stringify({source:'supplied offline snapshot', exceptions:exceptions(snapshot)},null,2));
}
