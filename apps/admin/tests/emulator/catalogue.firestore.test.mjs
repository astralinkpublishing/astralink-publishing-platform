// M03.2 Firestore Emulator Security Rules Verification
// Verifies that all 8 Central Catalogue collections enforce strict server-only authority
// even against authenticated, verified active admins with publisher claims.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CATALOGUE_COLLECTIONS } from '../../server/catalogue/repository.mjs';

const host = process.env.FIRESTORE_EMULATOR_HOST;
if (!/^127\.0\.0\.1:[1-9]\d{1,4}$/.test(host ?? '')) {
  throw new Error('Set FIRESTORE_EMULATOR_HOST to the loopback emulator address (e.g. 127.0.0.1:8080).');
}

const project = 'demo-astralink-catalogue';
const base = `http://${host}/v1/projects/${project}/databases/(default)/documents/`;

function emulatorToken(uid, claims) {
  const now = Math.floor(Date.now() / 1000);
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return [
    encode({ alg: 'none', typ: 'JWT' }),
    encode({
      aud: project,
      iss: `https://securetoken.google.com/${project}`,
      sub: uid,
      iat: now,
      exp: now + 900,
      auth_time: now,
      email: `${uid}@example.invalid`,
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
      ...claims,
    }),
    '',
  ].join('.');
}

function call(path, method, token, fields) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  return fetch(base + path, {
    method,
    headers,
    body: fields ? JSON.stringify({ fields }) : undefined,
    redirect: 'error',
  });
}

test('M03.2 rules deny all browser reads and writes to Central Catalogue collections, even for active publisher admins', async () => {
  const admin = emulatorToken('cat-publisher', { cataloguePublisher: true, catalogueManager: true });
  const author = emulatorToken('cat-author', {});

  const seededAdmin = await call('admins/cat-publisher', 'PATCH', 'owner', {
    role: { stringValue: 'admin' },
    active: { booleanValue: true },
  });
  assert.equal(seededAdmin.status, 200, await seededAdmin.text());

  for (const col of Object.values(CATALOGUE_COLLECTIONS)) {
    const docPath = `${col}/synthetic-doc-1`;
    const seed = await call(docPath, 'PATCH', 'owner', { marker: { stringValue: 'server-seeded' } });
    assert.equal(seed.status, 200, await seed.text());

    for (const token of [undefined, author, admin]) {
      assert.equal((await call(docPath, 'GET', token)).status, 403, `Expected 403 GET on ${docPath}`);
      assert.equal((await call(docPath, 'PATCH', token, { marker: { stringValue: 'tamper' } })).status, 403, `Expected 403 PATCH on ${docPath}`);
      assert.equal((await call(`${col}/new-doc`, 'PATCH', token, { marker: { stringValue: 'create' } })).status, 403, `Expected 403 CREATE on ${col}`);
      assert.equal((await call(docPath, 'DELETE', token)).status, 403, `Expected 403 DELETE on ${docPath}`);
    }
  }
});
