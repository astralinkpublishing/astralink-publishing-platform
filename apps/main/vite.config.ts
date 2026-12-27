import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import { combinedTarget } from './src/features/agreements/combinedTarget.ts';
import {validateHostedCanonicalBuild} from './src/features/agreements/hostedCanonicalBuild.ts';
import production from './firebase-applet-config.json' with { type: 'json' };

export default defineConfig(({ mode, command }) => {
  if (command === 'build' && mode === 'browser-test') throw new Error('The emulator preview is development-only.');
  const env = { ...loadEnv(mode, process.cwd()), ...process.env };
  const canonicalStaging=env.VITE_CANONICAL_PUBLISHING_REQUESTS==='true'||mode==='canonical-staging';
  if(canonicalStaging)validateHostedCanonicalBuild(env,production.projectId,command,mode);
  const netlifyPreview = env.CONTEXT === 'deploy-preview' || env.CONTEXT === 'branch-deploy';
  if (command === 'build' && netlifyPreview && (
    (env.VITE_COMBINED_STAGING !== 'true' && env.VITE_STAGED_AGREEMENTS !== 'true') ||
    [env.VITE_PRODUCTION_AGREEMENTS, env.VITE_PRODUCTION_PPMS, env.VITE_PRODUCTION_PPMS_OPERATIONS].includes('true')
  )) {
    throw new Error('Netlify previews require an isolated Firebase staging build.');
  }
  if (env.VITE_PRODUCTION_PPMS_OPERATIONS === 'true' && env.VITE_PRODUCTION_PPMS !== 'true') {
    throw new Error('Production PPMS operations require production PPMS.');
  }
  if (env.VITE_PRODUCTION_PPMS === 'true' && (env.VITE_PRODUCTION_AGREEMENTS !== 'true' ||
      env.VITE_STAGED_AGREEMENTS === 'true' || env.VITE_COMBINED_STAGING === 'true' ||
      mode === 'browser-test' || mode === 'combined-staging')) {
    throw new Error('Production PPMS requires the secure production agreement build.');
  }
  if ((mode === 'combined-staging' || env.ASTRALINK_COMBINED_STAGING_ENABLED === 'true') && env.VITE_COMBINED_STAGING !== 'true') {
    throw new Error('Combined staging build flag is required.');
  }
  if (env.VITE_COMBINED_STAGING === 'true') {
    if (env.VITE_PRODUCTION_AGREEMENTS === 'true' || env.VITE_STAGED_AGREEMENTS === 'true') throw new Error('Conflicting staging configuration.');
    combinedTarget(env.VITE_STAGING_FIREBASE_CONFIG, production.projectId);
  }
  const isVitest = process.env.VITEST === 'true';
  const isIsolatedMode =
    netlifyPreview ||
    mode === 'browser-test' ||
    mode === 'combined-staging' ||
    env.VITE_COMBINED_STAGING === 'true' ||
    env.VITE_STAGED_AGREEMENTS === 'true';

  if (!isVitest && !isIsolatedMode) {
    if (env.VITE_PRODUCTION_AGREEMENTS === undefined) process.env.VITE_PRODUCTION_AGREEMENTS = 'true';
    if (env.VITE_PRODUCTION_PPMS === undefined && process.env.VITE_PRODUCTION_AGREEMENTS !== 'false') {
      process.env.VITE_PRODUCTION_PPMS = 'true';
    }
    if (env.VITE_PRODUCTION_PPMS_OPERATIONS === undefined && process.env.VITE_PRODUCTION_PPMS !== 'false') {
      process.env.VITE_PRODUCTION_PPMS_OPERATIONS = 'true';
    }
  }

  return {
    plugins: [react(), tailwindcss(), ...(canonicalStaging?[{
      name:'astralink-canonical-hosted-staging',
      enforce:'pre' as const,
      resolveId(source:string){
        if(source.endsWith('firebase-applet-config.json'))return '\0staging-project-comparison';
      },
      load(id:string){
        // Only the ID is needed to validate isolation. Never bundle the production defaults.
        if(id==='\0staging-project-comparison')return 'export default '+JSON.stringify({projectId:production.projectId})+';';
      },
      transformIndexHtml(html:string){return {html:html.replace(/<title>(.*?)<\/title>/i,'<title>STAGING — $1</title>'),tags:[
        {tag:'meta',attrs:{name:'robots',content:'noindex,nofollow'},injectTo:'head' as const},
        {tag:'meta',attrs:{name:'referrer',content:'no-referrer'},injectTo:'head' as const},
        {tag:'div',attrs:{id:'astralink-staging-notice',role:'status',style:'position:fixed;bottom:8px;right:8px;z-index:9999;pointer-events:none;background:#14213D;color:white;padding:5px 9px;border-radius:4px;font:600 11px system-ui'},children:'STAGING — TEST DATA ONLY',injectTo:'body' as const}
      ]};}
    }]:[])],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
      dedupe: ['react', 'react-dom', 'lucide-react'],
    },
    build: {
      ...(canonicalStaging?{outDir:'dist-staging-website',emptyOutDir:true}:{}),
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'vendor-react',
                test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
                priority: 30,
              },
              {
                name: 'vendor-firebase',
                test: /node_modules[\\/](firebase|@firebase)[\\/]/,
                priority: 25,
              },
              {
                name: 'vendor-motion',
                test: /node_modules[\\/](motion|framer-motion)[\\/]/,
                priority: 20,
              },
            ],
          },
        },
      },
    },
    optimizeDeps: {
      entries: ['index.html', 'src/pages/*.tsx'],
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'lucide-react',
        'motion/react',
        'firebase/app',
        'firebase/auth',
        'firebase/firestore',
        'jspdf',
        'jspdf-autotable',
      ],
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
