import express from 'express';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { authorApi } from '../../server/author-api';
import { createReviewCatalogueFeed, reviewCatalogueHttpHandler } from '../../server/catalogue/reviewFeed.mjs';
import { authorImage, parseAuthorFeed, profilesFromCatalogue } from '../../src/lib/authorCatalogue';

type DocData = Record<string, unknown>;

function makeNativeFirestore(seed: Record<string, Record<string, DocData>>) {
  const store = new Map<string, DocData>();
  for (const [col, docs] of Object.entries(seed)) {
    for (const [id, data] of Object.entries(docs)) {
      store.set(`${col}/${id}`, structuredClone(data));
    }
  }

  const snapFor = (path: string) => {
    const val = store.get(path);
    const id = path.split('/').pop()!;
    return {
      id,
      exists: val !== undefined,
      data: () => (val === undefined ? undefined : structuredClone(val)),
    };
  };

  function makeQuery(collectionName: string, filters: Array<[string, string, unknown]> = [], limitN?: number) {
    const q = {
      __collection: collectionName,
      __filters: filters,
      __limit: limitN,
      where(field: string, op: string, value: unknown) {
        return makeQuery(collectionName, [...filters, [field, op, value]], limitN);
      },
      orderBy() {
        return q;
      },
      limit(n: number) {
        return makeQuery(collectionName, filters, n);
      },
      async get() {
        const prefix = `${collectionName}/`;
        const docs = [];
        for (const [key, val] of store.entries()) {
          if (!key.startsWith(prefix) || key.slice(prefix.length).includes('/')) continue;
          let ok = true;
          for (const [field, op, expected] of filters) {
            if (op === '==' && val[field] !== expected) {
              ok = false;
              break;
            }
          }
          if (ok) {
            const id = key.slice(prefix.length);
            docs.push({ id, exists: true, data: () => structuredClone(val) });
          }
        }
        return { docs: typeof limitN === 'number' ? docs.slice(0, limitN) : docs };
      },
    };
    return q;
  }

  const db = {
    store,
    doc(path: string) {
      return {
        __path: path,
        async get() {
          return snapFor(path);
        },
        async set(data: DocData, opts?: { merge?: boolean }) {
          if (opts?.merge && store.has(path)) {
            store.set(path, { ...store.get(path)!, ...structuredClone(data) });
          } else {
            store.set(path, structuredClone(data));
          }
        },
      };
    },
    collection(name: string) {
      return {
        ...makeQuery(name),
        doc(id: string) {
          return db.doc(`${name}/${id}`);
        },
      };
    },
    async runTransaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
      const writes: Array<{ path: string; data?: DocData; merge?: boolean; remove?: boolean }> = [];
      let writeStarted = false;
      const tx = {
        async get(ref: { __path?: string; __collection?: string; get?: () => Promise<unknown> }) {
          if (writeStarted) {
            throw new Error('Firestore transactions require all reads before all writes.');
          }
          if (ref.__path) return snapFor(ref.__path);
          if (typeof ref.get === 'function') return ref.get();
          throw new Error('Unsupported ref');
        },
        create(ref: { __path: string }, data: DocData) {
          writeStarted = true;
          writes.push({ path: ref.__path, data: structuredClone(data), merge: false });
        },
        set(ref: { __path: string }, data: DocData, opts?: { merge?: boolean }) {
          writeStarted = true;
          writes.push({ path: ref.__path, data: structuredClone(data), merge: Boolean(opts?.merge) });
        },
        update(ref: { __path: string }, data: DocData) {
          writeStarted = true;
          writes.push({ path: ref.__path, data: structuredClone(data), merge: true });
        },
        delete(ref: { __path: string }) {
          writeStarted = true;
          writes.push({ path: ref.__path, remove: true });
        },
      };
      const out = await fn(tx);
      for (const w of writes) {
        if (w.remove) {
          store.delete(w.path);
        } else if (w.merge && store.has(w.path)) {
          store.set(w.path, { ...store.get(w.path)!, ...w.data! });
        } else {
          store.set(w.path, w.data!);
        }
      }
      return out;
    },
  };
  return db;
}

describe('End-to-end Author Profile workflow: Author Portal -> Main Server -> Admin -> Main Our Authors', () => {
  it('routes partial portal save, large photo manual edit, bank verification, and live Our Authors feed without leaking private data', async () => {
    const db = makeNativeFirestore({
      admins: {
        'uid-admin': { email: 'admin@astralink.in', role: 'admin', active: true },
      },
      crm_authors: {
        'AUTH-E2E-1': {
          id: 'AUTH-E2E-1',
          name: 'Ananya Deshmukh',
          email: 'ananya@example.in',
          portalEmail: 'ananya@example.in',
          registrationSource: 'online',
          profileUnlocked: false,
        },
      },
      authors: {
        'AUTH-E2E-1': {
          id: 'AUTH-E2E-1',
          name: 'Ananya Deshmukh',
          portalEmail: 'ananya@example.in',
        },
      },
      author_accounts: {
        'uid-ananya': {
          firebaseUid: 'uid-ananya',
          authorId: 'AUTH-E2E-1',
          verifiedEmail: 'ananya@example.in',
          roles: ['author'],
          status: 'active',
          authorWorkspaceEligible: true,
          authorizedProjectIds: [],
        },
      },
      author_uid_links: {
        'uid-ananya': {
          firebaseUid: 'uid-ananya',
          authorId: 'AUTH-E2E-1',
          status: 'active',
        },
      },
    });

    const projectId = 'spartan-monument-v7cdj';
    const auth = {
      async verifyIdToken(token: string) {
        if (token === 'tok-admin') {
          return {
            uid: 'uid-admin',
            email: 'admin@astralink.in',
            email_verified: true,
            aud: projectId,
            iss: `https://securetoken.google.com/${projectId}`,
            exp: Math.floor(Date.now() / 1000) + 3600,
          };
        }
        if (token === 'tok-author') {
          return {
            uid: 'uid-ananya',
            email: 'ananya@example.in',
            email_verified: true,
            aud: projectId,
            iss: `https://securetoken.google.com/${projectId}`,
            exp: Math.floor(Date.now() / 1000) + 3600,
          };
        }
        throw new Error('Invalid token');
      },
    };

    const app = express();
    app.patch(
      ['/api/v1/author-portal/profile', '/api/v1/authors/:authorId/profile'],
      express.json({ limit: '2.5mb' }),
    );
    app.use('/api/v1', express.json({ limit: '64kb' }));
    app.use(authorApi(db as never, auth as never, projectId, undefined, false, undefined, true));
    const feed = createReviewCatalogueFeed({ db: db as never, auth: auth as never, allowPublicProfiles: true });
    app.all('/api/authors/catalogue', reviewCatalogueHttpHandler(feed));

    const server = createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    try {
      // 1. Author fills partial profile from Author Portal (Name + State/District + Phone; no photo/bio/bank yet)
      const portalSave = await fetch(`${baseUrl}/api/v1/author-portal/profile`, {
        method: 'PATCH',
        headers: {
          authorization: 'Bearer tok-author',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          mobileNumber: '+91 98220 11223',
          addressLine: '14 FC Road',
          state: 'Maharashtra',
          district: 'Pune',
          pinCode: '411004',
        }),
      });
      expect(portalSave.status).toBe(200);
      const portalSaveJson = (await portalSave.json()) as { author: { progressPercent: number } };
      expect(portalSaveJson.author.progressPercent).toBeGreaterThan(0);
      expect(portalSaveJson.author.progressPercent).toBeLessThan(100);

      // 2. Admin directory shows half-completed profile immediately
      const dirRes = await fetch(`${baseUrl}/api/v1/authors`, {
        headers: { authorization: 'Bearer tok-admin' },
      });
      expect(dirRes.status).toBe(200);
      const dirJson = (await dirRes.json()) as {
        items: Array<{ id: string; progressPercent: number; bankVerificationStatus: string }>;
      };
      const row = dirJson.items.find((a) => a.id === 'AUTH-E2E-1');
      expect(row).toBeDefined();
      expect(row?.progressPercent).toBeGreaterThan(0);
      expect(row?.bankVerificationStatus).toBe('not_provided');

      // 3. Hard Lock blocks enabling Our Authors while photo & bio are missing
      const lockedRes = await fetch(`${baseUrl}/api/v1/authors/AUTH-E2E-1/public-visibility`, {
        method: 'PATCH',
        headers: {
          authorization: 'Bearer tok-admin',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ showOnOurAuthors: true }),
      });
      expect(lockedRes.status).toBe(400);

      // 4. Admin uploads a >70KB raster JPEG portrait + bio + bank details + PAN (exceeds 64KB default limit!)
      const largePortrait = `data:image/jpeg;base64,${'A'.repeat(90_000)}`;
      const adminEdit = await fetch(`${baseUrl}/api/v1/authors/AUTH-E2E-1/profile`, {
        method: 'PATCH',
        headers: {
          authorization: 'Bearer tok-admin',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          name: 'Ananya Deshmukh',
          photo: largePortrait,
          bio: 'Contemporary Marathi and English novelist chronicling western Maharashtra.',
          panNumber: 'ABCDE1234F',
          bankDetails: {
            accountHolderName: 'Ananya Deshmukh',
            bankName: 'HDFC Bank',
            accountNumber: '50100123456789',
            ifscCode: 'HDFC0000123',
            accountType: 'Savings',
            branchName: 'FC Road Pune',
          },
          category: 'Fiction',
          role: 'Novelist',
          displayOrder: 3,
        }),
      });
      expect(adminEdit.status).toBe(200);

      // 5. Admin verifies bank -> Author Portal immediately gets Bank Verified badge
      const verifyRes = await fetch(`${baseUrl}/api/v1/authors/AUTH-E2E-1/bank-verification`, {
        method: 'POST',
        headers: {
          authorization: 'Bearer tok-admin',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ decision: 'verify' }),
      });
      expect(verifyRes.status).toBe(200);

      const portalRead = await fetch(`${baseUrl}/api/v1/author-portal/profile`, {
        headers: { authorization: 'Bearer tok-author' },
      });
      expect(portalRead.status).toBe(200);
      const portalJson = (await portalRead.json()) as {
        author: { badges: Array<{ label: string }>; bankVerification: { status: string } };
      };
      expect(portalJson.author.bankVerification.status).toBe('verified');
      expect(portalJson.author.badges.map((b) => b.label)).toContain('Bank Verified');

      // 6. Admin enables "Show on Our Authors"
      const publishRes = await fetch(`${baseUrl}/api/v1/authors/AUTH-E2E-1/public-visibility`, {
        method: 'PATCH',
        headers: {
          authorization: 'Bearer tok-admin',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          showOnOurAuthors: true,
          category: 'Fiction',
          role: 'Novelist',
          displayOrder: 3,
        }),
      });
      expect(publishRes.status).toBe(200);

      // 7. Main Website /api/authors/catalogue returns live author WITH intact >70KB portrait & ZERO private fields
      const catRes = await fetch(`${baseUrl}/api/authors/catalogue`);
      expect(catRes.status).toBe(200);
      const catJson = await catRes.json();
      const parsed = parseAuthorFeed(catJson, true);
      const profiles = profilesFromCatalogue(parsed);
      const liveAuthor = profiles.find((p) => p.id === 'AUTH-E2E-1');
      expect(liveAuthor).toBeDefined();
      expect(liveAuthor?.name).toBe('Ananya Deshmukh');
      expect(liveAuthor?.category).toBe('Fiction');
      expect(liveAuthor?.role).toBe('Novelist');
      expect(authorImage(liveAuthor?.photo ?? '')).toBe(largePortrait);

      // Zero private data in public feed
      const rawFeed = JSON.stringify(catJson);
      expect(rawFeed).not.toContain('50100123456789');
      expect(rawFeed).not.toContain('HDFC0000123');
      expect(rawFeed).not.toContain('ABCDE1234F');
      expect(rawFeed).not.toContain('ananya@example.in');
      expect(rawFeed).not.toContain('98220');
      expect(rawFeed).not.toContain('FC Road');

      // Rejects SVG data URLs (XSS guard)
      expect(authorImage('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=')).toBe('');
    } finally {
      server.close();
    }
  });

  it('allows pre-agreement signed-in users to read and save partial author profile while keeping ?view=access strictly gated', async () => {
    const db = makeNativeFirestore({
      admins: {
        'uid-admin': { email: 'admin@astralink.in', role: 'admin', active: true },
      },
    });
    const projectId = 'spartan-monument-v7cdj';
    const auth = {
      async verifyIdToken(token: string) {
        if (token === 'tok-admin') {
          return {
            uid: 'uid-admin',
            email: 'admin@astralink.in',
            email_verified: true,
            aud: projectId,
            iss: `https://securetoken.google.com/${projectId}`,
            exp: Math.floor(Date.now() / 1000) + 3600,
          };
        }
        if (token === 'tok-new-user') {
          return {
            uid: 'uid-brand-new-123',
            name: 'Karan Mehta',
            email: 'karan@example.in',
            email_verified: true,
            aud: projectId,
            iss: `https://securetoken.google.com/${projectId}`,
            exp: Math.floor(Date.now() / 1000) + 3600,
          };
        }
        throw new Error('Invalid token');
      },
    };

    const app = express();
    app.patch(
      ['/api/v1/author-portal/profile', '/api/v1/authors/:authorId/profile'],
      express.json({ limit: '2.5mb' }),
    );
    app.use('/api/v1', express.json({ limit: '64kb' }));
    app.use(authorApi(db as never, auth as never, projectId, undefined, false, undefined, true));

    const server = createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    try {
      // 1. ?view=access remains strictly 403 for unactivated users
      const accessRes = await fetch(`${baseUrl}/api/v1/author-portal/profile?view=access`, {
        headers: { authorization: 'Bearer tok-new-user' },
      });
      expect(accessRes.status).toBe(403);

      // 2. Open GET /api/v1/author-portal/profile works pre-agreement and shows Aspiring Author badge
      const readRes = await fetch(`${baseUrl}/api/v1/author-portal/profile`, {
        headers: { authorization: 'Bearer tok-new-user' },
      });
      expect(readRes.status).toBe(200);
      const readJson = (await readRes.json()) as {
        author: { id: string; badges: Array<{ label: string }> };
      };
      expect(readJson.author.id).toMatch(/^AUTH-USR-/);
      expect(readJson.author.badges.map((b) => b.label)).toContain('Aspiring Author');

      // 3. Pre-agreement user saves partial profile -> appears live in Admin Authors directory
      const saveRes = await fetch(`${baseUrl}/api/v1/author-portal/profile`, {
        method: 'PATCH',
        headers: {
          authorization: 'Bearer tok-new-user',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          name: 'Karan Mehta',
          mobileNumber: '+91 98100 55443',
          state: 'Rajasthan',
          district: 'Jaipur',
          pinCode: '302001',
        }),
      });
      expect(saveRes.status).toBe(200);

      const adminDir = await fetch(`${baseUrl}/api/v1/authors`, {
        headers: { authorization: 'Bearer tok-admin' },
      });
      expect(adminDir.status).toBe(200);
      const dirJson = (await adminDir.json()) as {
        items: Array<{ id: string; name: string; progressPercent: number }>;
      };
      const found = dirJson.items.find((a) => a.id === readJson.author.id);
      expect(found).toBeDefined();
      expect(found?.name).toBe('Karan Mehta');
      expect(found?.progressPercent).toBeGreaterThan(0);
    } finally {
      server.close();
    }
  });
});
