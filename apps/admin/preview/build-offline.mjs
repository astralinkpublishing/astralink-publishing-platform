import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { build } from 'vite';

const output = resolve(process.argv[2] ?? 'dist-preview-offline');
const scratch = await mkdtemp(join(tmpdir(), 'astralink-ppms-offline-'));
try {
  await mkdir(output, { recursive: true });
  for (const entry of ['admin', 'author']) {
    const folder = join(scratch, entry);
    const brandAssets = new Map();
    for (const path of ['/brand/astralink-horizontal.svg', '/brand/astralink-signin-vertical.svg', '/brand/astralink-rail-icon.svg']) {
      const svg = await readFile(resolve('public', path.slice(1)));
      brandAssets.set(path, 'data:image/svg+xml;base64,' + svg.toString('base64'));
    }
    // Inline literal brand asset references before minification can split or encode them.
    const inlineBrandAssets = {
      name: 'offline-inline-brand-assets',
      enforce: 'pre',
      transform(source, id) {
        if (!/\.[cm]?[jt]sx?(?:\?|$)/.test(id) || id.includes('/node_modules/')) return null;
        let code = source;
        for (const [path, uri] of brandAssets) code = code.replaceAll(path, uri);
        return code === source ? null : {code, map: null};
      },
    };
    await build({
      plugins: [inlineBrandAssets],
      configFile: entry === 'admin' ? 'vite.config.ts' : 'vite.author.config.mjs',
      mode: 'ppms-preview',
      build: {
        outDir: folder,
        rollupOptions: { output: { inlineDynamicImports: true } },
      },
    });

    const html = await readFile(join(folder, 'index.html'), 'utf8');
    const scriptTag = html.match(/<script type="module"[^>]*src="\/(assets\/[\w.-]+\.js)"[^>]*><\/script>/);
    const styleTag = html.match(/<link rel="stylesheet"[^>]*href="\/(assets\/[\w.-]+\.css)"[^>]*>/);
    if (!scriptTag || !styleTag) throw new Error('Expected one bundled script and stylesheet.');
    let code = await readFile(join(folder, scriptTag[1]), 'utf8');
    for (const brandPath of ['/brand/astralink-horizontal.svg', '/brand/astralink-signin-vertical.svg', '/brand/astralink-rail-icon.svg']) {
      if (!code.includes(brandPath)) continue;
      const svg = await readFile(join(folder, brandPath));
      code = code.replaceAll(brandPath, 'data:image/svg+xml;base64,' + svg.toString('base64'));
    }
    code = code.replace(/<\/script/gi, '<\\/script');
    let css = await readFile(join(folder, styleTag[1]), 'utf8');
    const fontPaths = new Set(Array.from(css.matchAll(/\/assets\/[\w.-]+\.woff2/g), match => match[0]));
    for (const asset of fontPaths) {
      const font = await readFile(join(folder, asset.slice(1)));
      css = css.replaceAll(asset, 'data:font/woff2;base64,' + font.toString('base64'));
    }
    if (/<\/style/i.test(css)) throw new Error('Unexpected style markup.');
    const hash = createHash('sha256').update(code).digest('base64');
    const policy = `default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'`;
    const compiled = html
      .replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n<meta http-equiv="Content-Security-Policy" content="${policy}">`)
      .replace(scriptTag[0], () => '<script type="module">' + code + '</script>')
      .replace(styleTag[0], () => '<style>' + css + '</style>');
    await writeFile(join(output, 'Astralink-PPMS-' + entry + '.html'), compiled);
  }
} finally {
  await rm(scratch, { recursive: true, force: true });
}
