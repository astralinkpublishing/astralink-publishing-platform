import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer, request as httpRequest } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const port = Number(process.env.PORT ?? 3000);
const [initial, ...extra] = process.argv.slice(2);

const apps = {
  main: { label: 'Astralink Publishing', folder: 'main', port: 43101, base: '/', healthPath: '/health' },
  admin: { label: 'Astralink Admin', folder: 'admin', port: 43102, base: '/admin/', healthPath: '/admin/' },
  author: { label: 'Author Portal', folder: 'admin', port: 43103, base: '/author-portal/', healthPath: '/author-portal/' },
  api: { label: 'Publishing API (Dev Preview)', folder: 'admin', port: 43105, base: '/api/v1/', healthPath: '/healthz' },
};

const mountedApps = ['admin', 'author'];
const workspacePath = name => resolve(root, 'apps', apps[name].folder);
const hasWorkspace = name => existsSync(resolve(workspacePath(name), 'package.json'));

function appFromPath(path) {
  if (path === '/api/v1' || path.startsWith('/api/v1/')) return 'api';
  for (const name of mountedApps) {
    const base = apps[name].base;
    if (path === base.slice(0, -1) || path.startsWith(base)) return name;
  }
  return 'main';
}

if (!Number.isInteger(port) || port < 1 || port > 65535 ||
    Object.values(apps).some(app => app.port === port) ||
    (initial && !Object.hasOwn(apps, initial)) || extra.length) {
  throw new Error('Invalid server port or application selection.');
}

const state = new Map();

function buildChildEnv(name) {
  const env = { ...process.env, DISABLE_HMR: 'true' };
  delete env.VITE_BROWSER_TEST_PROJECT;
  delete env.VITE_BROWSER_TEST_AUTH;
  delete env.VITE_BROWSER_TEST_FIRESTORE;
  delete env.VITE_ASTRALINK_MAIN_PREVIEW;
  if (name === 'main') {
    env.PORT = String(apps.main.port);
    env.NODE_ENV = 'development';
    env.VITE_ASTRALINK_AUTHOR_REVIEW = 'false';
    env.VITE_DEV_PREVIEW_PUBLISHING_API = 'true';
    env.VITE_PRODUCTION_AGREEMENTS = 'false';
    env.VITE_PRODUCTION_PPMS = 'false';
    env.VITE_PRODUCTION_PPMS_OPERATIONS = 'false';
  }
  if (name === 'admin' || name === 'author') {
    env.VITE_DEV_PREVIEW_PUBLISHING_API = 'true';
  }
  if (name === 'api') {
    env.NODE_ENV = 'development';
    env.ASTRALINK_INTERNAL_TEST_PLAN_ENABLED = env.ASTRALINK_INTERNAL_TEST_PLAN_ENABLED ?? 'true';
    env.ASTRALINK_FIRST_PARTY_SIGNING_ENABLED = 'true';
  }
  return env;
}

function start(name) {
  if (state.has(name)) return state.get(name);
  const cwd = workspacePath(name);
  const requireFromApp = createRequire(resolve(cwd, 'package.json'));
  let child;

  if (name === 'api') {
    child = spawn(
      process.execPath,
      [resolve(root, 'tools/preview-publishing-api.mjs'), String(apps.api.port)],
      { cwd: root, env: buildChildEnv(name), stdio: 'inherit' },
    );
  } else if (name === 'main') {
    let tsxLoader;
    try {
      tsxLoader = requireFromApp.resolve('tsx');
    } catch {
      throw new Error('Install the workspace dependencies with npm ci first (missing tsx).');
    }
    child = spawn(
      process.execPath,
      ['--import', pathToFileURL(tsxLoader).href, resolve(cwd, 'server.ts')],
      { cwd, env: buildChildEnv(name), stdio: 'inherit' },
    );
  } else {
    try {
      requireFromApp.resolve('vite');
    } catch {
      throw new Error('Install the workspace dependencies with npm ci first (missing vite).');
    }
    child = spawn(
      process.execPath,
      [resolve(root, 'tools/preview-app.mjs'), name, String(apps[name].port), apps[name].base],
      { cwd, env: buildChildEnv(name), stdio: 'inherit' },
    );
  }

  const runtime = { child, error: null, ready: null, status: 'starting' };
  child.once('error', error => { runtime.error = error; });
  child.once('exit', code => {
    runtime.error = new Error(`${name} server exited with code ${code}`);
    if (state.get(name) === runtime) runtime.status = 'failed';
  });

  runtime.ready = (async () => {
    const deadline = Date.now() + 60_000;
    const probeUrl = `http://127.0.0.1:${apps[name].port}${apps[name].healthPath}`;
    while (!runtime.error && Date.now() < deadline) {
      try {
        const response = await fetch(probeUrl, { signal: AbortSignal.timeout(1_500) });
        await response.body?.cancel();
        if (response.ok) {
          runtime.status = 'ready';
          return;
        }
      } catch {
        // Wait for server startup.
      }
      await new Promise(done => setTimeout(done, 150));
    }
    child.kill();
    throw runtime.error ?? new Error(`${name} server did not start in time.`);
  })();

  state.set(name, runtime);
  runtime.ready.catch(error => {
    runtime.error = error;
    runtime.status = 'failed';
    console.error(`[Astralink:${name}]`, error.message);
  });
  return runtime;
}

function loadingPage(name, failed = false) {
  const href = apps[name].base;
  const message = !failed
    ? `Starting ${apps[name].label}. This page will refresh automatically.`
    : hasWorkspace(name)
      ? 'Check the development console for the startup error.'
      : `Missing apps/${apps[name].folder}/package.json.`;
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
${failed ? '' : '<meta http-equiv="refresh" content="1">'}
<title>${apps[name].label}</title>
<style>body{font:15px system-ui,sans-serif;color:#0a2a66;background:#f7f9fc;margin:0}main{max-width:34rem;margin:16vh auto;padding:2rem}p{color:#53647c;line-height:1.5}a{color:#0a2a66;font-weight:600}</style>
<main><h1>${failed ? `${apps[name].label} could not start` : `Opening ${apps[name].label}…`}</h1><p>${message}</p><a href="${href}">Reload</a></main></html>`;
}

function forwardHeaders(req, upstreamPort) {
  const headers = {};
  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    const lower = key.toLowerCase();
    if (lower === 'host' || lower === 'connection' || lower === 'keep-alive' || lower === 'upgrade') continue;
    headers[key] = value;
  }
  headers.host = `127.0.0.1:${upstreamPort}`;
  if (req.headers.host) headers['x-forwarded-host'] = req.headers.host;
  headers['x-forwarded-proto'] = req.headers['x-forwarded-proto'] || 'http';
  return headers;
}

const server = createServer((req, res) => {
  const respond = (code, body, extra = {}) =>
    res.writeHead(code, { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8', ...extra }).end(body);

  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  const path = url.pathname;

  if (path === '/_workspace' || path.startsWith('/_workspace/')) {
    return respond(303, '', { Location: '/' });
  }

  let decoded;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return respond(400, 'Invalid request path.');
  }
  if (/(?:^|\/)\.(?:env[^/]*|git)(?:\/|$)/i.test(decoded) || /^\/(?:backup|third-party|Astralink-Commerce)(?:\/|$)/i.test(decoded)) {
    return respond(403, 'Forbidden.');
  }

  if (path === '/bookstore' || path.startsWith('/bookstore/')) {
    return respond(303, '', { Location: '/authors' });
  }
  // Route the unified account publishing document to the same mounted author app.
  // Its assets continue to use /author-portal/ so independent builds stay intact.
  if (path === '/account/publishing') {
    return respond(303, '', { Location: '/account/publishing/' + url.search });
  }
  const accountPublishingDocument = path === '/account/publishing/';
  const selected = accountPublishingDocument ? 'author' : appFromPath(path);
  const base = apps[selected].base;
  if (selected !== 'main' && selected !== 'api' && path === base.slice(0, -1)) {
    return respond(303, '', { Location: base + url.search });
  }

  if (!hasWorkspace(selected)) {
    return respond(503, loadingPage(selected, true), { 'Content-Type': 'text/html; charset=utf-8' });
  }

  let runtime;
  try {
    runtime = start(selected);
  } catch (error) {
    console.error(`[Astralink:${selected}]`, error.message);
    return respond(503, loadingPage(selected, true), { 'Content-Type': 'text/html; charset=utf-8' });
  }

  const wantsDocument = (req.headers.accept ?? '').includes('text/html') || path === '/' || path === base || accountPublishingDocument;
  if (runtime.status === 'failed') {
    state.delete(selected);
    return respond(503, loadingPage(selected, true), { 'Content-Type': 'text/html; charset=utf-8' });
  }
  if (runtime.status === 'starting') {
    if (wantsDocument) {
      return respond(200, loadingPage(selected), { 'Content-Type': 'text/html; charset=utf-8' });
    }
    return respond(503, 'Server is starting.', { 'Retry-After': '1' });
  }

  const upstreamPort = apps[selected].port;
  const upstream = httpRequest({
    hostname: '127.0.0.1',
    port: upstreamPort,
    method: req.method,
    path: (accountPublishingDocument ? apps.author.base : url.pathname) + url.search,
    headers: forwardHeaders(req, upstreamPort),
  }, reply => {
    res.writeHead(reply.statusCode ?? 502, reply.headers);
    reply.pipe(res);
  });

  upstream.on('error', () => {
    if (!res.headersSent) respond(502, 'Upstream connection ended.');
    else res.destroy();
  });

  res.on('close', () => {
    if (!res.writableEnded) upstream.destroy();
  });

  if (req.method === 'GET' || req.method === 'HEAD') {
    upstream.end();
  } else {
    req.pipe(upstream);
  }
});

server.on('error', error => {
  console.error(error.message);
  for (const { child } of state.values()) child.kill();
  process.exitCode = 1;
});

server.listen(port, '0.0.0.0', () => {
  console.log(`[Astralink] Unified live dev server listening on http://0.0.0.0:${port} (/, /admin/, /author-portal/, /api/v1/)`);
  if (process.env.ASTRALINK_DEV_NO_AUTOSTART !== 'true') {
    const bootTarget = initial || 'main';
    try {
      start('api');
      start(bootTarget);
    } catch (error) {
      console.error(`[Astralink:${bootTarget}]`, error.message);
    }
  }
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    for (const { child } of state.values()) child.kill();
    server.closeAllConnections();
    server.close();
  });
}
