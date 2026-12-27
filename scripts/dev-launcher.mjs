import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number.parseInt(process.env.PORT || '3000', 10) || 3000;
const HOST = '0.0.0.0';
const cliTarget = (process.argv[2] || '').trim().toLowerCase();

const APPS = {
  main: {
    id: 'main',
    name: 'Astralink Main Website',
    description: 'Public publishing platform, plans, author directory, and account portal.',
    cwd: path.join(rootDir, 'apps/main'),
    port: 4101,
    directUrl: '/',
    aliasPrefix: '/_workspace/app/main',
    command: ['npx', 'tsx', 'server.ts'],
    env: (port) => ({
      PORT: String(port),
      DISABLE_HMR: 'true',
    }),
  },
  admin: {
    id: 'admin',
    name: 'Astralink Admin Workspace',
    description: 'Publishing operations, CRM, agreements, projects and royalties.',
    cwd: path.join(rootDir, 'apps/admin'),
    port: 4102,
    directUrl: '/_workspace/app/admin/',
    aliasPrefix: '/_workspace/app/admin',
    command: [
      'npx',
      'vite',
      '--mode',
      'ppms-preview',
      '--base=/_workspace/app/admin/',
      '--host',
      '127.0.0.1',
      '--port',
      '4102',
      '--strictPort',
    ],
    env: () => ({
      DISABLE_HMR: 'true',
    }),
  },
  author: {
    id: 'author',
    name: 'Astralink Author Portal',
    description: 'Independent Author Portal entry point for agreements, proofs, copies, and royalties.',
    cwd: path.join(rootDir, 'apps/admin'),
    port: 4103,
    directUrl: '/_workspace/app/author/',
    aliasPrefix: '/_workspace/app/author',
    command: [
      'npx',
      'vite',
      '--config',
      'vite.author.config.mjs',
      '--mode',
      'ppms-preview',
      '--base=/_workspace/app/author/',
      '--host',
      '127.0.0.1',
      '--port',
      '4103',
      '--strictPort',
    ],
    env: () => ({
      DISABLE_HMR: 'true',
    }),
  },
};

const children = new Map();

function checkPortOpen(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => {
      socket.destroy();
      resolve(false);
    });
  });
}

async function waitForPort(port, timeoutMs = 25000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await checkPortOpen(port)) return true;
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}

function ensureAppStarted(appId) {
  const app = APPS[appId];
  const existing = children.get(appId);
  if (existing && existing.proc && existing.proc.exitCode === null) {
    return existing.readyPromise;
  }

  const [bin, ...args] = app.command;
  const proc = spawn(bin, args, {
    cwd: app.cwd,
    env: {
      ...process.env,
      ...app.env(app.port),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let lastError = '';
  proc.stdout.on('data', (chunk) => {
    process.stdout.write(`[${appId}] ${chunk}`);
  });
  proc.stderr.on('data', (chunk) => {
    const text = String(chunk);
    lastError = (lastError + text).slice(-2000);
    process.stderr.write(`[${appId}] ${chunk}`);
  });
  proc.on('exit', (code, signal) => {
    console.error(`[launcher] ${appId} exited (code=${code}, signal=${signal})`);
    const state = children.get(appId);
    if (state && state.proc === proc) {
      children.delete(appId);
    }
  });

  const readyPromise = waitForPort(app.port, 30000).then((ok) => {
    if (!ok) {
      throw new Error(lastError || `Timed out waiting for ${app.name} on port ${app.port}.`);
    }
    return app;
  });

  children.set(appId, { proc, readyPromise, startedAt: new Date().toISOString() });
  return readyPromise;
}

function renderSelectorHtml() {
  const cards = Object.values(APPS)
    .map((app) => {
      const running = children.has(app.id);
      return `<a class="card" href="${app.directUrl}">
        <div class="row"><strong>${app.name}</strong><span class="state">${running ? 'Running' : 'On demand'}</span></div>
        <p>${app.description}</p>
        <code>${app.directUrl}</code>
      </a>`;
    })
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Astralink Workspace Switcher</title>
  <style>
    body{margin:0;font-family:system-ui,-apple-system,sans-serif;background:#F5F8FC;color:#0A2A66;padding:32px 20px}
    main{max-width:860px;margin:0 auto}
    h1{margin:0 0 8px;font-size:26px}
    .sub{margin:0 0 24px;color:#53647C;font-size:14px}
    .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:16px}
    .card{display:block;padding:18px;border-radius:12px;background:#fff;border:1px solid #E2EAF5;text-decoration:none;color:inherit;transition:border-color .15s,transform .15s}
    .card:hover{border-color:#CE6C2F;transform:translateY(-2px)}
    .row{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px}
    .state{font-size:12px;color:#AD5528;font-weight:600}
    p{margin:0 0 12px;font-size:13px;line-height:1.5;color:#53647C}
    code{font-size:12px;color:#0A2A66;background:#F5F8FC;padding:3px 7px;border-radius:6px}
  </style>
</head>
<body>
  <main>
    <h1>Astralink Monorepo Preview</h1>
    <p class="sub">3 applications · author-v1 — Choose an application to open in preview.</p>
    <div class="grid">${cards}</div>
  </main>
</body>
</html>`;
}

function renderStartupErrorHtml(appName, errMessage) {
  const safeMsg = String(errMessage || 'Server failed to start.')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><title>${appName} — Startup Error</title>
<style>body{font-family:system-ui,sans-serif;background:#F5F8FC;color:#0A2A66;padding:32px}main{max-width:680px;margin:0 auto;background:#fff;border:1px solid #E2EAF5;border-radius:12px;padding:24px}pre{background:#0D1B33;color:#E2EAF5;padding:12px;border-radius:8px;overflow:auto;font-size:12px}a,button{display:inline-block;margin-top:12px;margin-right:8px;padding:9px 16px;border-radius:8px;border:0;background:#0A2A66;color:#fff;text-decoration:none;cursor:pointer;font-size:14px}</style>
</head>
<body><main><h1>${appName} could not start</h1><pre>${safeMsg}</pre><button onclick="location.reload()">Retry</button><a href="/_workspace">Switch preview</a></main></body></html>`;
}

function proxyRequest(req, res, port, targetPath) {
  const headers = { ...req.headers, host: `127.0.0.1:${port}` };
  const proxyReq = http.request(
    {
      hostname: '127.0.0.1',
      port,
      path: targetPath,
      method: req.method,
      headers,
    },
    (proxyRes) => {
      res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
      proxyRes.pipe(res, { end: true });
    },
  );

  proxyReq.on('error', (err) => {
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
    }
    res.end(`Upstream proxy error: ${err.message}`);
  });

  req.pipe(proxyReq, { end: true });
}

function resolveTarget(urlPath) {
  if (urlPath === '/_workspace/app/admin') return { redirect: '/_workspace/app/admin/' };
  if (urlPath.startsWith('/_workspace/app/admin/')) {
    return { appId: 'admin', targetPath: urlPath };
  }
  if (urlPath === '/_workspace/app/author') return { redirect: '/_workspace/app/author/' };
  if (urlPath.startsWith('/_workspace/app/author/')) {
    return { appId: 'author', targetPath: urlPath };
  }
  if (urlPath === '/_workspace/app/main' || urlPath.startsWith('/_workspace/app/main/')) {
    const stripped = urlPath.replace(/^\/_workspace\/app\/main/, '') || '/';
    return { appId: 'main', targetPath: stripped };
  }
  if (cliTarget && APPS[cliTarget] && urlPath === '/') {
    if (cliTarget !== 'main') {
      return { redirect: APPS[cliTarget].directUrl };
    }
  }
  return { appId: 'main', targetPath: urlPath };
}

const server = http.createServer(async (req, res) => {
  const rawUrl = req.url || '/';
  const qIndex = rawUrl.indexOf('?');
  const pathname = qIndex >= 0 ? rawUrl.slice(0, qIndex) : rawUrl;
  const search = qIndex >= 0 ? rawUrl.slice(qIndex) : '';

  if (pathname === '/_workspace' || pathname === '/_workspace/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(renderSelectorHtml());
    return;
  }

  if (pathname === '/_workspace/status') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(
      JSON.stringify({
        selector: '3 applications · author-v1',
        apps: Object.values(APPS).map((a) => ({
          id: a.id,
          name: a.name,
          directUrl: a.directUrl,
          running: children.has(a.id),
        })),
      }),
    );
    return;
  }

  const route = resolveTarget(pathname);
  if (pathname === '/bookstore' || pathname.startsWith('/bookstore/')) {
    res.writeHead(303, { Location: '/authors' });
    return res.end();
  }
  if (route.redirect) {
    res.writeHead(307, { Location: route.redirect + search });
    res.end();
    return;
  }

  const app = APPS[route.appId];
  try {
    await ensureAppStarted(app.id);
    proxyRequest(req, res, app.port, route.targetPath + search);
  } catch (err) {
    res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(renderStartupErrorHtml(app.name, err instanceof Error ? err.message : String(err)));
  }
});

function shutdown() {
  for (const { proc } of children.values()) {
    try {
      proc.kill('SIGTERM');
    } catch {
      // ignore
    }
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.listen(PORT, HOST, () => {
  console.log(`[Astralink Launcher] Listening on http://${HOST}:${PORT} (selector at /_workspace)`);
  const defaultApp = APPS[cliTarget] ? cliTarget : 'main';
  void ensureAppStarted(defaultApp).catch((err) => {
    console.error(`[Astralink Launcher] Initial ${defaultApp} warmup failed:`, err.message);
  });
});
