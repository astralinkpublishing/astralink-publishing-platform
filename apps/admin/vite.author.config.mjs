import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
import { localFirebase } from './preview/local-firebase.mjs';
import { excludeInternalAssets } from './preview/exclude-internal-assets.mjs';
import { stagingClientPlugin } from './preview/staging-client.mjs';

const path = relative => fileURLToPath(new URL(relative, import.meta.url));

export default defineConfig(({ mode }) => ({
  root: path('./author'),
  publicDir: path('./public'),
  plugins:
    mode === 'ppms-preview'
      ? [tailwindcss(), localFirebase(), excludeInternalAssets()]
      : [tailwindcss(), excludeInternalAssets(), ...(mode === 'ppms-staging' ? [stagingClientPlugin('author')] : [])],
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: {
      '@': path('./src'),
    },
  },
  server: {
    host: '127.0.0.1',
    hmr: false,
    fs: { allow: [
      path('.'), path('../main/src/components/common'), path('../main/src/components/plans/PlanPackageIcon.tsx'),
      path('../main/src/lib'), path('../main/src/features/account/accountDocumentsClient.ts'), path('../../node_modules'),
    ] },
  },
  build: { outDir: path('./dist-author'), emptyOutDir: true },
}));
