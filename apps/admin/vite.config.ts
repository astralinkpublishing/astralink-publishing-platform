import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
import { localFirebase } from './preview/local-firebase.mjs';
import { excludeInternalAssets } from './preview/exclude-internal-assets.mjs';
import { stagingClientPlugin } from './preview/staging-client.mjs';

export default defineConfig(({ mode }) => ({
  plugins:
    mode === 'ppms-preview'
      ? [tailwindcss(), localFirebase(), excludeInternalAssets()]
      : [tailwindcss(), excludeInternalAssets(), ...(mode === 'ppms-staging' ? [stagingClientPlugin('admin')] : [])],
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  optimizeDeps: {
    include: [
      'react',
      'react-dom',
      'react-dom/client',
      'react/jsx-runtime',
      'react/jsx-dev-runtime',
      'sonner',
      'lucide-react',
      'motion/react',
      'jspdf',
      'class-variance-authority',
      'clsx',
      'tailwind-merge',
      'cn',
      'next-themes',
      '@base-ui/react/button',
      '@base-ui/react/dialog',
      '@base-ui/react/progress',
      '@base-ui/react/select',
      '@base-ui/react/tabs',
      'firebase/app',
      'firebase/auth',
      'firebase/firestore',
    ],
  },
  server: {
    host: '0.0.0.0',
    port: 3000,
    hmr: false,
    fs: {
      allow: [
        fileURLToPath(new URL('.', import.meta.url)),
        fileURLToPath(new URL('../main/src', import.meta.url)),
        fileURLToPath(new URL('../../node_modules', import.meta.url)),
      ],
    },
  },
}));
