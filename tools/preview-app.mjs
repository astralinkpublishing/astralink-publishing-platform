import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [app, port, base] = process.argv.slice(2);
const modes = { admin: 'development', author: 'development' };
if (!Object.hasOwn(modes, app) || !/^\d+$/.test(port) || !base) {
  throw new Error('Choose an Astralink application (admin, author), port, and base path.');
}

const workspace = process.cwd();
const require = createRequire(pathToFileURL(resolve(workspace, 'package.json')));
const { createServer } = await import(pathToFileURL(require.resolve('vite')));

const server = await createServer({
  root: app === 'author' ? resolve(workspace, 'author') : workspace,
  configFile: resolve(workspace, app === 'author' ? 'vite.author.config.mjs' : 'vite.config.ts'),
  cacheDir: resolve(workspace, 'node_modules/.vite-workspace', app),
  mode: modes[app],
  base,
  server: {
    host: '127.0.0.1',
    port: Number(port),
    strictPort: true,
    hmr: false,
    allowedHosts: true,
    fs: { allow: [workspace, resolve(workspace, '../../node_modules'), ...(app === 'author' ? [resolve(workspace, '../main/src')] : [])] },
  },
});

await server.listen();

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, async () => {
    const deadline = setTimeout(() => process.exit(0), 2_000);
    deadline.unref();
    try {
      await server.close();
    } finally {
      process.exit(0);
    }
  });
}
