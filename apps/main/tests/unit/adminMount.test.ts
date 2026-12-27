import express from 'express';
import { once } from 'node:events';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { mountAdmin } from '../../server/mountAdmin';

it('mounts the Admin SPA without falling back to Main or exposing missing assets', async () => {
  const dist = mkdtempSync(path.join(tmpdir(), 'astralink-admin-'));
  const app = express();
  mountAdmin(app, dist);
  app.get('*', (_req, res) => res.send('Main website'));
  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw Error('Missing address');
    const get = (route: string, accept = 'text/html') =>
      fetch('http://127.0.0.1:' + address.port + route, { redirect: 'manual', headers: { Accept: accept } });
    const redirect = await get('/admin?from=footer');
    expect(redirect.status).toBe(308);
    expect(redirect.headers.get('location')).toBe('/admin/?from=footer');
    expect((await get('/admin/')).status).toBe(503);
    expect((await get('/admin/assets/missing.js')).status).toBe(404);

    mkdirSync(path.join(dist, 'assets'));
    writeFileSync(path.join(dist, 'index.html'), '<title>Admin workspace</title>');
    writeFileSync(path.join(dist, 'assets/app.js'), '/* Admin bundle */');
    for (const route of ['/admin/', '/admin/projects']) {
      const response = await get(route);
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(await response.text()).toContain('Admin workspace');
    }
    expect(await (await get('/admin/assets/app.js', 'application/javascript')).text()).toBe('/* Admin bundle */');
    expect((await get('/admin/assets/missing')).status).toBe(404);
    expect((await get('/admin/missing.css')).status).toBe(404);
    expect((await get('/admin/projects', 'application/json')).status).toBe(404);
    expect(await (await get('/')).text()).toBe('Main website');
  } finally {
    server.close();
    rmSync(dist, { recursive: true, force: true });
  }
});
