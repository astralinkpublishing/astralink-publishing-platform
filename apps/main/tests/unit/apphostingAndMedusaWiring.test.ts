import { readFileSync } from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import express from 'express';
import { createMedusaStoreRouter } from '../../server/medusa/router';
import { createLiveBookstoreCatalogueHandler } from '../../server/medusa/bookstoreFeed';
import { createMedusaAdminRouter } from '../../server/medusa/adminRouter';

const MAIN_DIR = path.resolve(import.meta.dirname, '../..');
const APPHOSTING_PATH = path.join(MAIN_DIR, 'apphosting.yaml');

async function startTempServer(app: express.Express): Promise<{ baseUrl: string; close: () => Promise<void> }> {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolve({
        baseUrl: `http://127.0.0.1:${port}`,
        close: () => new Promise<void>((done) => server.close(() => done())),
      });
    });
  });
}

const REPO_ROOT = path.resolve(MAIN_DIR, '../..');

describe('Firebase App Hosting monorepo build, PORT=8080 readiness & author-only hosting', () => {
  it('removes commerce bindings, avoids buildCommand package.json rewriting, and keeps monorepo root valid', () => {
    const yaml = readFileSync(APPHOSTING_PATH, 'utf8');
    const activeLines = yaml
      .split('\n')
      .filter((line) => !line.trim().startsWith('#'))
      .join('\n');

    // Regression guard: buildCommand in apphosting.yaml rewrites root package.json with
    // dependencies:null and strips workspaces; outputFiles stripped node_modules.
    expect(activeLines).not.toMatch(/^\s*outputFiles:/m);
    expect(activeLines).not.toMatch(/^\s*buildCommand:/m);
    expect(activeLines).toContain('runCommand: node apps/main/server-hosting.mjs');

    // Root package.json must keep explicit dependencies object, workspaces, and the workspace App Hosting entry point
    const rootPkg = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
      workspaces?: string[];
      scripts?: Record<string, string>;
    };
    expect(rootPkg.dependencies).toEqual({});
    expect(rootPkg.workspaces).toContain('apps/*');
    expect(rootPkg.scripts?.['apphosting:build']).toBe(
      'npm run apphosting:build --workspace react-example',
    );

    // apps/main/package.json must build server-hosting.mjs and start without tsx in production
    const mainPkg = JSON.parse(readFileSync(path.join(MAIN_DIR, 'package.json'), 'utf8')) as {
      scripts?: Record<string, string>;
    };
    expect(mainPkg.scripts?.['apphosting:build']).toBe(
      'npm run build && npm run build:author:mounted --workspace astralink-admin',
    );
    expect(mainPkg.scripts?.['build']).toContain('build:server');
    expect(mainPkg.scripts?.['start']).toBe('NODE_ENV=production node server-hosting.mjs');
    expect(mainPkg.scripts?.['start']).not.toContain('tsx');

    expect(activeLines).not.toMatch(/MEDUSA_|ASTRALINK_COMMERCE_|ASTRALINK_BOOKSTORE_/);

    // Production safety invariants: no demo data, no live payments, Redis deferred, no leaked keys
    expect(activeLines).toMatch(/variable:\s*ALLOW_LIVE_PAYMENTS\s*\n\s*value:\s*"?false"?/);
    expect(activeLines).toMatch(/variable:\s*ZOHO_PAYMENTS_ENV\s*\n\s*value:\s*sandbox/);
    expect(activeLines).toMatch(/variable:\s*SEED_DEMO_DATA\s*\n\s*value:\s*"?false"?/);
    expect(activeLines).not.toContain('REDIS_URL');
    expect(activeLines).not.toMatch(/pk_[a-zA-Z0-9]{16,}|sk_[a-zA-Z0-9]{16,}|postgres:\/\//);

    expect(activeLines).toContain('https://admin.astralink.in');
  });

  it('allows trusted Bookstore and Admin origins while blocking untrusted Admin origins', async () => {
    const app = express();
    app.set('trust proxy', true);
    app.use('/api/medusa', createMedusaStoreRouter());
    app.all('/api/authors/catalogue', createLiveBookstoreCatalogueHandler());
    app.use(
      '/api/admin/v1/commerce',
      createMedusaAdminRouter({
        db: {} as never,
        auth: { verifyIdToken: async () => ({ uid: 'u1' } as never) },
        allowedOrigins: ['https://admin.astralink.in'],
      }),
    );

    const { baseUrl, close } = await startTempServer(app);
    try {
      const storePreflight = await fetch(`${baseUrl}/api/medusa/bookstore/cart`, {
        method: 'OPTIONS',
        headers: { Origin: 'https://books.astralink.in' },
      });
      expect(storePreflight.status).toBe(204);
      expect(storePreflight.headers.get('access-control-allow-origin')).toBe(
        'https://books.astralink.in',
      );

      const catPreflight = await fetch(`${baseUrl}/api/authors/catalogue`, {
        method: 'OPTIONS',
        headers: { Origin: 'https://books.astralink.in' },
      });
      expect(catPreflight.status).toBe(204);
      expect(catPreflight.headers.get('access-control-allow-origin')).toBe(
        'https://books.astralink.in',
      );

      const adminPreflight = await fetch(`${baseUrl}/api/admin/v1/commerce/status`, {
        method: 'OPTIONS',
        headers: { Origin: 'https://admin.astralink.in' },
      });
      expect(adminPreflight.status).toBe(204);
      expect(adminPreflight.headers.get('access-control-allow-origin')).toBe(
        'https://admin.astralink.in',
      );

      const blockedAdmin = await fetch(`${baseUrl}/api/admin/v1/commerce/status`, {
        method: 'GET',
        headers: { Origin: 'https://evil.example' },
      });
      expect(blockedAdmin.status).toBe(403);
    } finally {
      await close();
    }
  });

  it('builds server-hosting.mjs with esbuild and starts cleanly from monorepo root on 0.0.0.0:PORT without tsx', async () => {
    const outFile = path.join(MAIN_DIR, '.test-server-hosting.mjs');
    const esbuildBin = path.join(MAIN_DIR, 'node_modules/.bin/esbuild');

    execFileSync(
      esbuildBin,
      [
        path.join(MAIN_DIR, 'server.ts'),
        '--bundle',
        '--platform=node',
        '--format=esm',
        '--packages=external',
        `--outfile=${outFile}`,
      ],
      { cwd: MAIN_DIR, stdio: 'pipe' },
    );

    const testPort = 18080;
    const child = spawn(process.execPath, [path.relative(REPO_ROOT, outFile)], {
      cwd: REPO_ROOT,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        PORT: String(testPort),
        ASTRALINK_AUTHOR_INTAKE: 'true',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    try {
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Server startup timed out')), 8000);
        let stderr = '';
        child.stdout.on('data', (chunk) => {
          if (String(chunk).includes(`Listening on http://0.0.0.0:${testPort}`)) {
            clearTimeout(timeout);
            resolve();
          }
        });
        child.stderr.on('data', (chunk) => {
          stderr += String(chunk);
        });
        child.once('exit', (code) => {
          clearTimeout(timeout);
          reject(new Error(`Server exited early with code ${code}: ${stderr}`));
        });
      });

      const healthRes = await fetch(`http://127.0.0.1:${testPort}/healthz`);
      expect(healthRes.status).toBe(200);
      const healthBody = (await healthRes.json()) as { status: string; service: string };
      expect(healthBody).toEqual({ status: 'ok', service: 'astralink-main' });

      const origin = 'http://127.0.0.1:' + testPort;
      for (const endpoint of ['website-publishing-plans','my-agreement-requests','author-portal/profile']) {
        expect((await fetch(origin+'/api/v1/'+endpoint)).status).toBe(401);
      }
      expect((await fetch(origin+'/api/v1/publishing-projects',{method:'POST'})).status).toBe(401);
      for (const endpoint of ['admin/internal-test-plan','author-accounts','publishing-requests/abc/razorpay-verify']) {
        expect((await fetch(origin+'/api/v1/'+endpoint,{method:'POST'})).status).toBe(404);
      }
      const oldStore = await fetch(origin + '/bookstore/cart?account=private', { redirect: 'manual' });
      expect(oldStore.status).toBe(302);
      expect(oldStore.headers.get('location')).toBe('/authors');
      for (const path of ['/bookstore/cart', '/customers/sync', '/orders', '/digital-entitlements', '/carts/123/complete']) {
        const result = await fetch(origin + '/api/medusa' + path, {method: path === '/orders' || path === '/digital-entitlements' ? 'GET' : 'POST'});
        expect(result.status).toBe(410);
      }
      for (const route of ['/api/medusa/config','/api/medusa/plans','/api/admin/v1/commerce','/api/purchase-intents']) {
        expect((await fetch(origin + route)).status).toBe(410);
      }
    } finally {
      child.kill('SIGTERM');
      await new Promise<void>((done) => child.once('exit', () => done()));
      const { rmSync } = await import('node:fs');
      rmSync(outFile, { force: true });
    }
  });
});
