import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { build } from 'vite';
import tailwindcss from '@tailwindcss/vite';

const archived = resolve('backup/legacy-billing-store/billing');
const active = resolve('src/features/billing');
const output = resolve('dist-preview-offline', 'billing-fixture');

await build({
  configFile: false,
  root: resolve('browser-tests/fixtures/billing'),
  plugins: [
    tailwindcss(),
    {
      name: 'archived-billing-fixture-imports',
      enforce: 'pre',
      resolveId(source, importer) {
        if (!importer?.startsWith(archived + sep) || !source.startsWith('.')) return;
        if (source === '../../domain/billingNavigation') {
          return resolve(archived, '../domain/billingNavigation.ts');
        }
        const local = resolve(dirname(importer), source);
        if (['', '.tsx', '.ts'].some(extension => existsSync(local + extension))) return;
        const originalLocation = resolve(active, relative(archived, importer));
        return this.resolve(resolve(dirname(originalLocation), source), undefined, { skipSelf: true });
      },
    },
  ],
  resolve: { alias: { '@': resolve('src') } },
  build: { outDir: output, emptyOutDir: true },
});
writeFileSync(resolve(output, '.ppms-synthetic'), 'browser-test fixture\n');
mkdirSync(resolve(output, 'brand'), { recursive: true });
copyFileSync(resolve('public/brand/astralink-horizontal.svg'), resolve(output, 'brand/astralink-horizontal.svg'));

// Build an isolated Studio fixture under the existing localhost-only synthetic test root.
await build({configFile:false,root:resolve('browser-tests/fixtures/agreement-studio'),base:'/agreement-studio/',plugins:[tailwindcss()],resolve:{alias:{'@':resolve('src')}},build:{outDir:resolve(output,'agreement-studio'),emptyOutDir:true}});

await build({configFile:false,root:resolve('browser-tests/fixtures/author-agreement'),base:'/author-agreement/',plugins:[tailwindcss()],resolve:{alias:{'@':resolve('src')}},build:{outDir:resolve(output,'author-agreement'),emptyOutDir:true}});
