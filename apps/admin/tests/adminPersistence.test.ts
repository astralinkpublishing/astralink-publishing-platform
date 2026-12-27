import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AdminWrites } from '../src/domain/adminWrites.ts';
import { publishingOrigin } from '../src/domain/publishingOrigin.ts';

test('edits wait for creation and the updated ID set', async () => {
  const writes = new AdminWrites();
  const gate = Promise.withResolvers<void>();
  const order: string[] = [];
  const create = writes.enqueue(() => true, async () => {
    await gate.promise;
    order.push('created');
  });
  const edit = writes.enqueue(() => true, async () => { order.push('edited'); });
  await Promise.resolve();
  assert.deepEqual(order, []);
  gate.resolve();
  await Promise.all([create, edit]);
  assert.deepEqual(order, ['created', 'edited']);
});

test('rejected writes halt dependent edits until the server snapshot is reloaded', async () => {
  const writes = new AdminWrites();
  const first = writes.enqueue(() => true, async () => { throw Error('permission-denied'); });
  const next = writes.enqueue(() => true, async () => assert.fail('unexpected write'));
  await assert.rejects(first, /permission-denied/);
  await assert.rejects(next, /Reload/);
  assert.equal(writes.failed, true);
  await new AdminWrites().enqueue(() => true, async () => {});
});

test('switching accounts invalidates both pending and queued saves', async () => {
  const writes = new AdminWrites();
  let current = true;
  const active = () => current;
  const first = writes.enqueue(active, async () => { current = false; });
  const second = writes.enqueue(active, async () => assert.fail('stale account write'));
  await assert.rejects(first, /account changed/);
  await assert.rejects(second, /account changed/);
});

test('hosted publishing API accepts only HTTPS origins or their versioned root', () => {
  for (const value of [undefined,'','not a URL','http://api.example.test','https://user@api.example.test',
    'https://api.example.test/admin','https://api.example.test/?key=value','https://api.example.test/#other']) {
    assert.equal(publishingOrigin(value), null);
  }
  assert.equal(publishingOrigin(' https://api.example.test/api/v1/ '), 'https://api.example.test');
  assert.equal(publishingOrigin('https://api.example.test:8443/'), 'https://api.example.test:8443');
});
