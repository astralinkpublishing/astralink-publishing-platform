import {redirectAuthorEntry, redirectPublishingSignIn} from './server/redirectAuthorEntry';
import {mountAdmin} from './server/mountAdmin';
import {createUnicodeAgreementPdfRenderer} from '../admin/server/publishing-requests/unicode-agreement-pdf.mjs';
import {createNodeUnicodeAgreementPdfRenderer} from '../admin/server/publishing-requests/node-unicode-pdf.mjs';
import {receiptRouter} from './server/author-receipts.mjs';
import {createPublishingDbAdapter} from '../admin/server/foundation/firebase.mjs';
import { getStorage } from 'firebase-admin/storage';
import { createBucketFileAdapter } from '../admin/server/submissions/private-files.mjs';
import { authorFiles } from './server/author-files';
import { authorApi } from './server/author-api';
import { createAccountRouter } from './server/account/router';
import { createEmailOtpRouter } from './server/auth/emailOtpRouter';
import { createPublicConsultationsRouter } from './server/public/consultationsRouter';
import { DurableIntentStore } from './server/purchase-intents/durable';
import {assertIsolatedMain} from './server/isolatedGuard';
import express from 'express';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, initializeFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import {createReviewCatalogueFeed,reviewCatalogueHttpHandler} from './server/catalogue/reviewFeed.mjs';
import {createIsolatedCatalogueAdminRouter} from './server/catalogue/reviewAdminRouter.mjs';
import production from './firebase-applet-config.json' with { type: 'json' };
import { combinedTarget } from './src/features/agreements/combinedTarget';
import { createZohoPaymentsRouter } from './server/zoho-payments/router';
import { zohoHold, zohoPaymentHold } from './server/zohoHold';
const serverDir = path.dirname(fileURLToPath(import.meta.url));

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    await import('dotenv/config');
  }

  const app = express();
  app.set('trust proxy', true);
  app.disable('x-powered-by');
  app.disable('etag');

  // Lightweight Cloud Run / Firebase App Hosting liveness probe (never exposes secrets)
  app.get(['/health', '/healthz'], (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.status(200).json({ status: 'ok', service: 'astralink-main' });
  });

  if (process.env.VITE_CANONICAL_PUBLISHING_REQUESTS==='true' || process.env.VITE_STAGED_AGREEMENTS==='true') {
    throw Error('Serve the staging static build with its isolated publishing API. Main server uses production resources.');
  }
  const target = process.env.VITE_COMBINED_STAGING === 'true'
    ? combinedTarget(process.env.VITE_STAGING_FIREBASE_CONFIG, production.projectId)
    : production;
  assertIsolatedMain(process.env,target);
  const firebase = getApps()[0] ?? initializeApp({ projectId: target.projectId });
  const databaseId = target.firestoreDatabaseId || '(default)';
  let db: ReturnType<typeof getFirestore>;
  try {
    db = initializeFirestore(
      firebase,
      { preferRest: !process.env.FIRESTORE_EMULATOR_HOST },
      databaseId,
    );
  } catch {
    db = getFirestore(firebase, databaseId);
  }

  const intentStore = new DurableIntentStore(db);
  const apiSecurityHeaders: express.RequestHandler = (_req, res, next) => {
    res.set({
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    });
    next();
  };

  // Old commerce links must never create carts or initiate provider calls.
  app.use(['/api/medusa', '/api/admin/v1/commerce', '/api/purchase-intents'], apiSecurityHeaders,
    (_req, res) => res.status(410).json({error: 'Use the author workspace for publishing requests.'}));
  app.use('/api/payments/zoho', apiSecurityHeaders, zohoPaymentHold, createZohoPaymentsRouter(db, { firebaseApp: firebase, intentStore }));
  app.use('/api/billing/zoho-books', apiSecurityHeaders, zohoHold);
  const auth = getAuth(firebase);
  if (target === production && process.env.ASTRALINK_ISOLATED_SANDBOX !== 'true' &&
      process.env.ASTRALINK_AUTHOR_INTAKE === 'true') {
    app.use('/api/v1', apiSecurityHeaders);
    const privateStorage=process.env.ASTRALINK_AUTHOR_FILES==='true'
      ? createBucketFileAdapter(getStorage(firebase).bucket(production.storageBucket)) : undefined;
    const staffWorkspace = process.env.ASTRALINK_STAFF_WORKSPACE === 'true';
    if(privateStorage)app.use(authorFiles(db,auth,target.projectId,privateStorage,staffWorkspace));
    app.use(receiptRouter({db:createPublishingDbAdapter(db),auth,projectId:target.projectId}));
    app.patch(['/api/v1/author-portal/profile', '/api/v1/authors/:authorId/profile'], express.json({limit:'2.5mb'}));
    app.patch('/api/v1/publishing-requests/:id/legal-draft', express.json({limit:'256kb'}));
    app.post([
      '/api/v1/publishing-requests/:id/approve',
      '/api/v1/publishing-requests/:id/publisher-signature',
      '/api/v1/publishing-requests/:id/author-signature',
      '/api/v1/public/agreement-signing/:token/sign',
    ], express.json({limit:'256kb'}));
    app.put(['/api/v1/admin/challenges', '/api/v1/author-portal/challenges/:entryId/writeup'], express.json({limit:'2mb'}));
    app.put(['/api/v1/certificate-settings', '/api/v1/publishing-certificates/:projectId'], express.json({limit:'2.5mb'}));
    app.use('/api/v1', express.json({
      limit: '64kb',
      verify: (req, _res, buf) => {
        (req as unknown as { rawBody?: Buffer }).rawBody = buf;
      },
    }));
    const acceptance=process.env.ASTRALINK_AUTHOR_ACCEPTANCE==='true'&&Boolean(privateStorage);
    const {ASTRALINK_PDF_LATIN_FONT:latinFontPath,ASTRALINK_PDF_DEVANAGARI_FONT:devanagariFontPath}=process.env;
    const pdfOptions={latinFontPath,devanagariFontPath,chromiumSandbox:true};
    const renderer = acceptance
      ? (latinFontPath || devanagariFontPath)
        ? createUnicodeAgreementPdfRenderer(pdfOptions)
        : createNodeUnicodeAgreementPdfRenderer()
      : undefined;
    app.use(authorApi(db,auth,target.projectId,privateStorage,acceptance,renderer,staffWorkspace));
  }
  app.use('/api/account', apiSecurityHeaders, createAccountRouter(auth, db));
  app.use('/api/auth/email-otp', apiSecurityHeaders, createEmailOtpRouter(auth, db));
  app.use('/api/public/consultations', apiSecurityHeaders, createPublicConsultationsRouter(db));
  // Serve opted-in public author profiles across production and staging (including test authors).
  const feed = createReviewCatalogueFeed({ db, auth, allowPublicProfiles:
    process.env.ASTRALINK_ISOLATED_SANDBOX !== 'true' });
  app.all('/api/authors/catalogue', apiSecurityHeaders, reviewCatalogueHttpHandler(feed));
  if (process.env.ASTRALINK_ISOLATED_SANDBOX === 'true') {
    app.use('/api/admin/v1/catalogue', apiSecurityHeaders, createIsolatedCatalogueAdminRouter({ db, auth, feed }));
  }
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));

  // Do not forward legacy cart, tracking or customer parameters to the directory.
  app.use('/bookstore', apiSecurityHeaders, (req, res) => {
    if (req.method === 'GET' && req.accepts('html')) return res.redirect(302, '/authors');
    return res.sendStatus(410);
  });

  app.get('/account', redirectPublishingSignIn);
  const authorDist = path.resolve(serverDir, '../admin/dist-author-mounted');
  const authorEntry = path.join(authorDist, 'index.html');
  // The existing author bundle is mounted under the unified account namespace.
  // Keep the original asset base and legacy routes intact during migration.
  app.get(/^\/account\/publishing\/?$/, (req, res, next) => {
    if (!req.accepts('html')) return next();
    if (req.path === '/account/publishing') {
      return res.redirect(308, '/account/publishing/' + req.originalUrl.slice(req.path.length));
    }
    if (!existsSync(authorEntry)) {
      return res.status(503).send('Publishing workspace is unavailable.');
    }
    res.setHeader('Cache-Control', 'no-store');
    return res.sendFile(authorEntry);
  });
  if (existsSync(authorEntry)) {
    // Redirect entry URLs only. Mounted assets and older deep links keep their base.
    app.get(/^\/author-portal\/?$/, redirectAuthorEntry);
    app.use('/author-portal/', express.static(authorDist));
    app.get('/author-portal/*', (req, res) => {
      if (!req.accepts('html') || path.extname(req.path)) return res.sendStatus(404);
      res.sendFile(authorEntry);
    });
  }

  mountAdmin(app, path.resolve(serverDir, '../admin/dist-admin-mounted'));

  if (process.env.NODE_ENV !== 'production') {
    const { createServer } = await import('vite');
    const vite = await createServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  } else {
    const dist = path.resolve(serverDir, 'dist');
    const mainEntry = path.join(dist, 'index.html');
    if (existsSync(dist)) {
      app.use(
        express.static(dist, {
          setHeaders(res, filePath) {
            if (filePath.endsWith('index.html')) {
              res.setHeader('Cache-Control', 'no-store');
            }
          },
        }),
      );
    }
    app.get('*', (_req, res) => {
      if (!existsSync(mainEntry)) {
        return res.status(503).send('Main frontend bundle is unavailable.');
      }
      res.setHeader('Cache-Control', 'no-store');
      return res.sendFile(mainEntry);
    });
  }

  const parsedPort = Number.parseInt(process.env.PORT || '', 10);
  const port =
    Number.isFinite(parsedPort) && parsedPort > 0
      ? parsedPort
      : process.env.NODE_ENV === 'production'
        ? 8080
        : 3000;
  const host = process.env.ASTRALINK_ISOLATED_SANDBOX === 'true' ? '127.0.0.1' : '0.0.0.0';

  const server = app.listen(port, host, () => {
    console.log(`[Astralink-Main] Listening on http://${host}:${port}`);
  });
  server.on('error', (error) => {
    console.error('[Astralink-Main] HTTP server failed to bind:', error);
    process.exit(1);
  });
}

startServer().catch(error => {
  console.error('Failed to start Astralink Publishing:', error);
  process.exit(1);
});
