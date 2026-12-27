import assert from 'node:assert/strict';
import { test } from 'node:test';
import { customerEntry, mountedStaffGate } from '../src/domain/customerEntry.ts';

test('mounted My Account link stays on the same origin', () => {
  assert.equal(customerEntry('https://staff.example', true), '/account');
  assert.equal(customerEntry(undefined, true, '?section=projects&project=PRJ-4&next=https://example.org'), '/account/publishing/?section=projects&project=PRJ-4');
});
test('independent entry accepts only a configured HTTPS origin and known navigation values', () => {
  for (const url of [undefined,'http://x.test','https://u@x.test','https://x.test/path','javascript:alert(1)']) {
    assert.equal(customerEntry(url, false), null);
  }
  assert.equal(customerEntry('https://main.example/', false, '?section=plans&plan=Nova&token=private'), 'https://main.example/account/publishing/?section=plans&plan=Nova');
  assert.equal(customerEntry('https://main.example', false, '?section=unknown'), 'https://main.example/account');
});

test('mounted Admin keeps shared customer sessions at the account chooser until staff verification', () => {
  const visitor = { signedIn: false, isAdmin: false, preview: false };
  const customer = { ...visitor, signedIn: true };
  for (const path of ['/admin', '/admin/', '/admin/reports']) {
    assert.equal(mountedStaffGate(path, visitor), 'sign-in');
    assert.equal(mountedStaffGate(path, customer), 'switch');
    assert.equal(mountedStaffGate(path, { ...customer, isAdmin: true }), null);
    assert.equal(mountedStaffGate(path, { ...customer, preview: true }), null);
  }
  for (const path of ['/', '/account', '/account/publishing/', '/administrator', '/author-portal/']) {
    assert.equal(mountedStaffGate(path, customer), null);
  }
});
