import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

test('unified live dev server removes launcher and normalizes mounted app slashes', { timeout: 15000 }, async () => {
  const reservation = createServer();
  await new Promise((resolve, reject) => {
    reservation.once('error', reject);
    reservation.listen(0, '127.0.0.1', resolve);
  });
  const port = reservation.address().port;
  await new Promise(resolve => reservation.close(resolve));

  const child = spawn(process.execPath, [fileURLToPath(new URL('./preview.mjs', import.meta.url))], {
    env: { ...process.env, PORT: String(port), ASTRALINK_DEV_NO_AUTOSTART: 'true' },
    stdio: 'ignore',
  });
  const origin = 'http://127.0.0.1:' + port;

  try {
    let response;
    for (let i = 0; i < 60; i++) {
      try {
        response = await fetch(origin + '/_workspace', { redirect: 'manual', signal: AbortSignal.timeout(500) });
        break;
      } catch {
        await delay(100);
      }
    }
    assert.ok(response, 'server did not start');
    assert.equal(response.status, 303);
    assert.equal(response.headers.get('location'), '/');

    const retired = await fetch(origin + '/bookstore/cart?uid=private', { redirect: 'manual' });
    assert.equal(retired.status, 303);
    assert.equal(retired.headers.get('location'), '/authors');
    for (const prefix of ['/admin', '/author-portal']) {
      const redirectRes = await fetch(origin + prefix, { redirect: 'manual' });
      assert.equal(redirectRes.status, 303);
      assert.equal(redirectRes.headers.get('location'), prefix + '/');
    }

    const accountPublishing = await fetch(origin + '/account/publishing?section=projects', { redirect: 'manual' });
    assert.equal(accountPublishing.status, 303);
    assert.equal(accountPublishing.headers.get('location'), '/account/publishing/?section=projects');

    const secretBlock = await fetch(origin + '/.env');
    assert.equal(secretBlock.status, 403);
  } finally {
    child.kill();
  }
});
