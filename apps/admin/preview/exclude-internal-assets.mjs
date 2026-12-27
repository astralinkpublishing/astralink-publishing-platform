import { existsSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Vite plugin that prevents internal AI Studio prompt/spec attachments under
 * `public/assets/aistudio/` from ever being served or bundled into production,
 * author portal, or preview build outputs.
 */
export function excludeInternalAssets() {
  let outDir = 'dist';

  return {
    name: 'astralink-exclude-internal-assets',
    configResolved(config) {
      outDir = resolve(config.root, config.build?.outDir ?? 'dist');
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (typeof req.url === 'string' && req.url.startsWith('/assets/aistudio/')) {
          res.statusCode = 404;
          res.end('Not Found');
          return;
        }
        next();
      });
    },
    closeBundle() {
      const target = resolve(outDir, 'assets/aistudio');
      if (existsSync(target)) {
        rmSync(target, { recursive: true, force: true });
      }
    },
  };
}
