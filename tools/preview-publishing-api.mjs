import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { BackendHttpError } from '../apps/admin/server/foundation/auth.mjs';
import { createTransactionalFirestoreAdapter } from '../apps/admin/server/foundation/transactions.mjs';
import { createPublishingRequestApiHandler } from '../apps/admin/server/publishing-requests/apiHandler.mjs';
import { INTERNAL_TEST_PLAN_CONFIG_PATH } from '../apps/admin/server/publishing-requests/internal-test-plan.mjs';
import { createCrmAndRegistrationApiHandler } from '../apps/admin/server/crm/apiHandler.mjs';
import { createAuthorIdentityApiHandler } from '../apps/admin/server/author-identity/apiHandler.mjs';
import { createProjectWorkflow } from '../apps/admin/server/ppms/workflow.mjs';
import { createWorkflowRoutes } from '../apps/admin/server/ppms/apiHandler.mjs';
import { createCommercialRoutes } from '../apps/admin/server/commercial/apiHandler.mjs';
import { createSubmissionRoutes } from '../apps/admin/server/submissions/apiHandler.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const BOOTSTRAPPED_ADMIN_EMAIL = 'astralinkpublishing@gmail.com';

/**
 * Authoritative commercial plan catalog matching Astralink Publishing INR plans.
 * Strictly ASCII-safe text so first-party agreement PDF rendering always succeeds.
 * `internal_test_v1` is NEVER hardcoded here — it is injected dynamically by
 * `apps/admin/server/publishing-requests/internal-test-plan.mjs` for authorized
 * testers in non-production environments only.
 */
export const DEV_PREVIEW_COMMERCIAL_PLAN_CATALOG = Object.freeze({
  starlite: Object.freeze({
    planId: 'starlite',
    version: '1.0.0',
    planName: 'Starlite',
    active: true,
    basePricePaise: 99900,
    currency: 'INR',
    includedServices: Object.freeze([
      'eBook publishing on Amazon Kindle & Google Play Books',
      'Standard eBook cover design',
      'Digital interior formatting',
      '100% net profit royalty',
    ]),
    deliverables: Object.freeze([
      'eBook edition formatting (EPUB)',
      'Standard cover design',
      'Amazon Kindle & Google Play Books distribution',
    ]),
    includedAuthorCopies: 0,
    royaltyTerms: '100% net profit royalty on eBook sales',
    publishingTimeline: '15-20 business days',
  }),
  nova: Object.freeze({
    planId: 'nova',
    version: '1.0.0',
    planName: 'Nova',
    active: true,
    basePricePaise: 199900,
    currency: 'INR',
    includedServices: Object.freeze([
      'eBook publishing across major digital platforms',
      'Custom eBook cover design',
      'Professional eBook formatting & proofreading pass',
      '100% net profit royalty',
    ]),
    deliverables: Object.freeze([
      'eBook edition formatting (EPUB)',
      'Custom cover design',
      'Global eBook distribution setup',
    ]),
    includedAuthorCopies: 0,
    royaltyTerms: '100% net profit royalty on eBook sales',
    publishingTimeline: '15-25 business days',
  }),
  nebula: Object.freeze({
    planId: 'nebula',
    version: '1.0.0',
    planName: 'Nebula',
    active: true,
    basePricePaise: 249900,
    currency: 'INR',
    includedServices: Object.freeze([
      'Paperback & eBook publishing',
      'Official ISBN & barcode allotment',
      'Standard cover design & interior formatting',
      '3 complimentary author copies',
    ]),
    deliverables: Object.freeze([
      'Paperback & eBook interior formatting',
      'ISBN & barcode registration',
      '3 complimentary author copies',
    ]),
    includedAuthorCopies: 3,
    royaltyTerms: '100% net profit royalty on print and eBook sales',
    publishingTimeline: '25-35 business days',
  }),
  orbit: Object.freeze({
    planId: 'orbit',
    version: '1.0.0',
    planName: 'Orbit',
    active: true,
    basePricePaise: 399900,
    currency: 'INR',
    includedServices: Object.freeze([
      'Paperback & eBook publishing across India & global channels',
      'Official ISBN & barcode allotment',
      'Custom cover design & professional formatting',
      '5 complimentary author copies',
    ]),
    deliverables: Object.freeze([
      'Paperback & eBook interior formatting',
      'Custom cover design concepts',
      'ISBN allocation & print distribution',
      '5 complimentary author copies',
    ]),
    includedAuthorCopies: 5,
    royaltyTerms: '100% net profit royalty on print and eBook sales',
    publishingTimeline: '25-35 business days',
  }),
  galaxy: Object.freeze({
    planId: 'galaxy',
    version: '1.0.0',
    planName: 'Galaxy',
    active: true,
    basePricePaise: 799900,
    currency: 'INR',
    includedServices: Object.freeze([
      'Paperback & eBook publishing with priority editorial support',
      'Official ISBN & barcode allotment',
      'Premium custom cover design & interior layout',
      '10 complimentary author copies',
    ]),
    deliverables: Object.freeze([
      'Paperback & eBook interior formatting',
      'Premium cover design concepts & revisions',
      'ISBN allocation & expanded retail distribution',
      '10 complimentary author copies',
    ]),
    includedAuthorCopies: 10,
    royaltyTerms: '100% net profit royalty on print and eBook sales',
    publishingTimeline: '25-40 business days',
  }),
  supernova: Object.freeze({
    planId: 'supernova',
    version: '1.0.0',
    planName: 'Supernova',
    active: true,
    basePricePaise: 1499900,
    currency: 'INR',
    includedServices: Object.freeze([
      'Full-service Paperback & eBook publishing with dedicated manager',
      'Official ISBN & barcode allotment',
      'Bespoke cover design, copy-editing & interior layout',
      '20 complimentary author copies',
    ]),
    deliverables: Object.freeze([
      'Full editing, proofreading & Paperback/eBook layout',
      'Bespoke cover design concepts & revisions',
      'ISBN allocation & priority distribution',
      '20 complimentary author copies',
    ]),
    includedAuthorCopies: 20,
    royaltyTerms: '100% net profit royalty on print and eBook sales',
    publishingTimeline: '30-45 business days',
  }),
});

export function assertDevPreviewAllowed(env = process.env) {
  if (
    env.NODE_ENV === 'production' ||
    env.ASTRALINK_ENV === 'production' ||
    env.ASTRALINK_RELEASE_CHANNEL === 'production'
  ) {
    throw new Error('Development preview publishing API is strictly disabled in production.');
  }
}

function readProjectId() {
  try {
    const raw = readFileSync(resolve(root, 'apps/main/firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw);
    if (typeof parsed?.projectId === 'string' && parsed.projectId.trim()) {
      return parsed.projectId.trim();
    }
  } catch {
    // Fall back to env if present
  }
  return process.env.GCLOUD_PROJECT || 'spartan-monument-v7cdj';
}

function createPersistentLocalDb(dataFile) {
  let initialDocs = {};
  if (existsSync(dataFile)) {
    try {
      const parsed = JSON.parse(readFileSync(dataFile, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        initialDocs = parsed;
      }
    } catch {
      initialDocs = {};
    }
  }

  const base = createTransactionalFirestoreAdapter(initialDocs);

  const flush = () => {
    try {
      mkdirSync(resolve(dataFile, '..'), { recursive: true });
      const snapshot = base.snapshotAll();
      const tmp = `${dataFile}.${process.pid}.tmp`;
      writeFileSync(tmp, JSON.stringify(snapshot, null, 2), 'utf8');
      renameSync(tmp, dataFile);
    } catch (err) {
      console.error('[Astralink:preview-api] Failed to persist isolated dev DB:', err?.message ?? err);
    }
  };

  return {
    getDoc: (...args) => base.getDoc(...args),
    listCollection: (...args) => base.listCollection(...args),
    query: (...args) => base.query(...args),
    snapshotAll: () => base.snapshotAll(),
    async runTransaction(fn) {
      const result = await base.runTransaction(fn);
      flush();
      return result;
    },
  };
}

function createLocalPrivateFileStorage(filesDir) {
  mkdirSync(filesDir, { recursive: true });
  const keyToPaths = (key) => {
    const hash = createHash('sha256').update(String(key)).digest('hex');
    return {
      dataPath: join(filesDir, `${hash}.bin`),
      metaPath: join(filesDir, `${hash}.meta.json`),
    };
  };

  return {
    async putImmutable(key, bytes, mime, digest) {
      const { dataPath, metaPath } = keyToPaths(key);
      const buf = Buffer.from(bytes);
      const actualDigest = createHash('sha256').update(buf).digest('hex');
      if (digest && actualDigest !== digest) {
        throw new BackendHttpError(409, 'FILE_CONFLICT', 'Uploaded bytes did not match expected SHA-256 digest.');
      }
      if (existsSync(dataPath)) {
        const existing = readFileSync(dataPath);
        if (!existing.equals(buf)) {
          throw new BackendHttpError(409, 'FILE_CONFLICT', 'This file version already contains different bytes.');
        }
        return '1';
      }
      writeFileSync(dataPath, buf);
      writeFileSync(
        metaPath,
        JSON.stringify({ key, mime, size: buf.length, sha256: actualDigest, generation: '1' }),
        'utf8',
      );
      return '1';
    },
    async get(key, generation) {
      if (generation && String(generation) !== '1') {
        throw new BackendHttpError(409, 'FILE_CONFLICT', 'Unexpected file generation.');
      }
      const { dataPath } = keyToPaths(key);
      if (!existsSync(dataPath)) {
        throw new BackendHttpError(503, 'STORAGE_UNAVAILABLE', 'Private file bytes are unavailable.');
      }
      return readFileSync(dataPath);
    },
  };
}

function createFirebaseTokenVerifierAdapter({ projectId, db, verifiedUsers }) {
  const requireFromMain = createRequire(resolve(root, 'apps/main/package.json'));
  const { getApps, initializeApp } = requireFromMain('firebase-admin/app');
  const { getAuth } = requireFromMain('firebase-admin/auth');
  const appName = `astralink-dev-preview-${projectId}`;
  const existingApp = getApps().find((a) => a.name === appName);
  const firebaseApp = existingApp ?? initializeApp({ projectId }, appName);
  const firebaseAuth = getAuth(firebaseApp);

  return {
    async verifyIdToken(token) {
      // Cryptographically verifies Firebase RS256 ID token against Google's public keys
      // (audience, issuer, signature, expiry) without requiring a service account private key.
      const decoded = await firebaseAuth.verifyIdToken(token, false);
      const uid = String(decoded?.uid ?? '').trim();
      const email = typeof decoded?.email === 'string' ? decoded.email.trim().toLowerCase() : '';
      const emailVerified = decoded?.email_verified === true;

      if (uid && email) {
        verifiedUsers.set(uid, { uid, email, emailVerified });
        if (emailVerified) {
          await db.runTransaction(async (tx) => {
            tx.set(`dev_preview_verified_users/${uid}`, {
              uid,
              email,
              emailVerified: true,
              verifiedAt: new Date().toISOString(),
            });
          });
        }
      }

      // Bootstrap the designated admin email in the isolated dev DB only after
      // cryptographic Firebase Auth verification succeeds.
      if (uid && emailVerified && email === BOOTSTRAPPED_ADMIN_EMAIL) {
        const adminDoc = await db.getDoc(`admins/${uid}`);
        if (!adminDoc.exists) {
          await db.runTransaction(async (tx) => {
            const current = await tx.get(`admins/${uid}`);
            if (!current.exists) {
              tx.set(`admins/${uid}`, {
                active: true,
                role: 'admin',
                email,
                bootstrappedForDevPreview: true,
                updatedAt: new Date().toISOString(),
              });
            }
          });
        }
      }

      return decoded;
    },
  };
}

function createDevPreviewIdentityVerifier(verifiedUsers, db) {
  return {
    configured: true,
    async verifyUidOwnership({ firebaseUid, expectedEmail }) {
      const cleanUid = String(firebaseUid ?? '').trim();
      const cleanEmail = String(expectedEmail ?? '').trim().toLowerCase();
      let seen = verifiedUsers.get(cleanUid);
      if (!seen && cleanUid && db) {
        const persisted = await db.getDoc(`dev_preview_verified_users/${cleanUid}`);
        const persistedData = persisted.exists ? persisted.data() : null;
        if (persistedData?.emailVerified === true) {
          seen = {
            uid: cleanUid,
            email: String(persistedData.email ?? '').trim().toLowerCase(),
            emailVerified: true,
          };
        }
      }
      if (!seen || seen.emailVerified !== true || seen.email !== cleanEmail) {
        return {
          verified: false,
          firebaseUid: cleanUid,
          verifiedEmail: seen?.email ?? null,
          reason:
            'Firebase UID has not been verified in this preview session or does not match the author email.',
        };
      }
      return {
        verified: true,
        firebaseUid: cleanUid,
        verifiedEmail: seen.email,
      };
    },
  };
}

export async function createDevPreviewPublishingServer(options = {}) {
  const env = options.env ?? process.env;
  assertDevPreviewAllowed(env);

  const storageDir =
    options.storageDir ?? join(tmpdir(), 'astralink-dev-preview-publishing');
  const db = options.db ?? createPersistentLocalDb(join(storageDir, 'db.json'));
  const privateStorage =
    options.privateStorage ?? createLocalPrivateFileStorage(join(storageDir, 'files'));
  const projectId = options.projectId ?? readProjectId();
  const verifiedUsers = new Map();

  // Seed initial non-production internal test plan config in isolated DB if absent.
  const existingConfig = await db.getDoc(INTERNAL_TEST_PLAN_CONFIG_PATH);
  if (!existingConfig.exists) {
    const initialEmails = Array.from(
      new Set(
        [
          BOOTSTRAPPED_ADMIN_EMAIL,
          ...(env.ASTRALINK_INTERNAL_TEST_PLAN_EMAILS
            ? String(env.ASTRALINK_INTERNAL_TEST_PLAN_EMAILS).split(/[\s,;]+/)
            : []),
        ]
          .map((e) => String(e).trim().toLowerCase())
          .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)),
      ),
    );
    await db.runTransaction(async (tx) => {
      const current = await tx.get(INTERNAL_TEST_PLAN_CONFIG_PATH);
      if (!current.exists) {
        tx.set(INTERNAL_TEST_PLAN_CONFIG_PATH, {
          enabled: env.ASTRALINK_INTERNAL_TEST_PLAN_ENABLED !== 'false',
          allowedEmails: initialEmails,
          updatedAt: new Date().toISOString(),
          updatedByUid: 'dev-preview-bootstrap',
        });
      }
    });
  }

  const auth =
    options.auth ??
    createFirebaseTokenVerifierAdapter({
      projectId,
      db,
      verifiedUsers,
    });
  const identityVerifier =
    options.identityVerifier ?? createDevPreviewIdentityVerifier(verifiedUsers, db);

  const internalTestPlan = options.internalTestPlan ?? {
    environment: 'development',
    enabled: env.ASTRALINK_INTERNAL_TEST_PLAN_ENABLED !== 'false',
    env: {
      ...env,
      NODE_ENV: 'development',
      ASTRALINK_INTERNAL_TEST_PLAN_ENABLED:
        env.ASTRALINK_INTERNAL_TEST_PLAN_ENABLED ?? 'true',
    },
  };

  const dependencies = {
    db,
    auth,
    projectId,
    privateStorage,
    planCatalog: DEV_PREVIEW_COMMERCIAL_PLAN_CATALOG,
    identityVerifier,
    firstPartySigningEnabled: true,
    internalTestPlan,
  };

  const handlePublishing = createPublishingRequestApiHandler(dependencies);
  const handleCrm = createCrmAndRegistrationApiHandler(dependencies);
  const handleIdentity = createAuthorIdentityApiHandler(dependencies);
  const workflow = createProjectWorkflow(dependencies);
  const handleSubmissions = createSubmissionRoutes({
    ...dependencies,
    onApproved: workflow.onApproved,
  });
  const handleWorkflow = createWorkflowRoutes(dependencies, workflow);
  const handleCommercial = createCommercialRoutes(dependencies);

  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const reply = (status, body) => {
      res.statusCode = status;
      res.end(JSON.stringify(body));
    };

    try {
      const parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
      if (req.method === 'GET' && parsedUrl.pathname === '/healthz') {
        return reply(200, {
          status: 'ok',
          service: 'astralink-dev-preview-publishing-api',
          environment: 'development',
          internalTestPlanSupported: true,
        });
      }

      if (
        (await handleCommercial(req, parsedUrl, reply)) ||
        (await handleSubmissions(req, res, parsedUrl, reply)) ||
        (await handleWorkflow(req, parsedUrl, reply))
      ) {
        return;
      }

      if (!['GET', 'POST', 'PATCH'].includes(req.method || '')) {
        return reply(405, { code: 'METHOD_NOT_ALLOWED' });
      }

      const pathname = parsedUrl.pathname;
      const maxBodyBytes =
        req.method === 'PATCH' && pathname === '/api/v1/author-portal/profile'
          ? 2_500_000
          : 262_144;
      let size = 0;
      const chunks = [];
      for await (const chunk of req) {
        size += chunk.length;
        if (size > maxBodyBytes) return reply(413, { code: 'BODY_TOO_LARGE' });
        chunks.push(chunk);
      }
      let body = null;
      if (size > 0) {
        const ct = String(req.headers['content-type'] || '').split(';')[0].trim();
        if (ct !== 'application/json') return reply(415, { code: 'JSON_REQUIRED' });
        try {
          body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        } catch {
          return reply(400, { code: 'INVALID_JSON' });
        }
      }

      const isIdentityRoute =
        pathname.startsWith('/api/v1/author-accounts') ||
        pathname.startsWith('/api/v1/author-invitations') ||
        pathname.startsWith('/api/v1/author-portal') ||
        pathname === '/api/v1/authors' ||
        pathname.startsWith('/api/v1/authors/');
      const isCrmRoute =
        pathname.startsWith('/api/v1/crm') ||
        pathname.startsWith('/api/v1/author-registrations') ||
        pathname.startsWith('/api/v1/author-identities');
      const targetHandler = isIdentityRoute
        ? handleIdentity
        : isCrmRoute
          ? handleCrm
          : handlePublishing;

      const result = await targetHandler({
        method: req.method,
        url: req.url,
        headers: req.headers,
        body,
      });
      reply(result.status, result.body);
    } catch (error) {
      if (error instanceof BackendHttpError) {
        return reply(error.status, { code: error.code, message: error.message });
      }
      console.error('[Astralink:preview-api] Unhandled error:', error?.message ?? error);
      return reply(503, { code: 'SERVICE_UNAVAILABLE' });
    }
  });

  return { server, db, verifiedUsers };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.argv[2] || process.env.PREVIEW_API_PORT || 43105);
  const { server } = await createDevPreviewPublishingServer();
  server.listen(port, '127.0.0.1', () => {
    console.log(`[Astralink:preview-api] Isolated dev publishing API listening on http://127.0.0.1:${port}`);
  });
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      server.closeAllConnections();
      server.close(() => process.exit(0));
    });
  }
}
