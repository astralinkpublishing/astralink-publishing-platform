import assert from 'node:assert/strict';
import { test } from 'node:test';
import { collections } from '../../server/ppms/final-review.mjs';

const host = process.env.FIRESTORE_EMULATOR_HOST;
if (!/^127\.0\.0\.1:[1-9]\d{1,4}$/.test(host ?? '')) {
  throw new Error('Set FIRESTORE_EMULATOR_HOST to the loopback emulator address.');
}
const project = 'demo-astralink-ppms';
const base = 'http://' + host + '/v1/projects/' + project + '/databases/(default)/documents/';

// Emulator-only identities. The privileged token seeds fixtures within this process.
function emulatorToken(uid, claims) {
  const now = Math.floor(Date.now() / 1000);
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  return [
    encode({ alg: 'none', typ: 'JWT' }),
    encode({ aud: project, iss: 'https://securetoken.google.com/' + project, sub: uid, iat: now, exp: now + 900,
      auth_time: now, email: uid + '@example.invalid', email_verified: true, firebase: { sign_in_provider: 'google.com' }, ...claims }),
    '',
  ].join('.');
}

function call(path, method, token, value) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  return fetch(base + path, {
    method, headers,
    body: value && JSON.stringify({ fields: value }),
    redirect: 'error',
  });
}

test('current rules deny browser reads and writes to trusted review data, even for authenticated admins', async () => {
  const admin = emulatorToken('test-publisher', { ppmsFinalReviewer: true });
  const author = emulatorToken('test-author', {});
  const role = await call('admins/test-publisher', 'PATCH', 'owner', {
    role: { stringValue: 'admin' }, active: { booleanValue: true },
  });
  assert.equal(role.status, 200, await role.text());
  assert.equal((await call('admins/test-publisher', 'GET', admin)).status, 200);

  for (const collection of Object.values(collections)) {
    const path = collection + '/project1';
    const record = { example: { stringValue: 'synthetic' } };
    const seeded = await call(path, 'PATCH', 'owner', record);
    assert.equal(seeded.status, 200, await seeded.text());
    for (const token of [undefined, author, admin]) {
      assert.equal((await call(path, 'GET', token)).status, 403);
      assert.equal((await call(path, 'PATCH', token, record)).status, 403);
      assert.equal((await call(collection + '/new-record', 'PATCH', token, record)).status, 403);
      assert.equal((await call(path, 'DELETE', token)).status, 403);
    }
  }
});
