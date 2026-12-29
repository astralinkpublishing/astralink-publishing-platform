import test from 'node:test';
import assert from 'node:assert/strict';
import { createCentralIdentityService } from '../server/author-identity/repository.mjs';
import { createPublishingRequestService } from '../server/publishing-requests/repository.mjs';
import { createBookProductionService } from '../server/ppms/bookProduction.mjs';
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const mainModulesDir = path.resolve(import.meta.dirname, '../../main/node_modules');
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('firebase-admin/')) {
      const sub = specifier.slice('firebase-admin/'.length);
      return {
        url: pathToFileURL(path.join(mainModulesDir, 'firebase-admin/lib', sub, 'index.js')).href,
        shortCircuit: true,
      };
    }
    return nextResolve(specifier, context);
  },
});
const { createPublishingDbAdapter } = await import('../server/foundation/firebase.mjs');

function createMemoryDb(seed: Record<string, Record<string, unknown>> = {}) {
  const store = new Map<string, Record<string, unknown>>(
    Object.entries(seed).map(([k, v]) => [k, structuredClone(v)]),
  );
  const getDoc = async (path: string) => {
    const data = store.get(path);
    return {
      exists: Boolean(data),
      id: path.split('/').at(-1) ?? '',
      data: () => (data ? structuredClone(data) : undefined),
    };
  };
  const api = {
    store,
    getDoc,
    query: async (collection: string, opts: { filters?: Record<string, unknown>; limit?: number } = {}) => {
      const prefix = collection + '/';
      const rows: Record<string, unknown>[] = [];
      for (const [k, v] of store.entries()) {
        if (!k.startsWith(prefix) || k.slice(prefix.length).includes('/')) continue;
        const match = Object.entries(opts.filters ?? {}).every(([f, val]) => v[f] === val);
        if (match) rows.push(structuredClone(v));
      }
      return rows.slice(0, opts.limit ?? 50);
    },
    runTransaction: async <T,>(fn: (tx: {
      get: typeof getDoc;
      create: (path: string, data: Record<string, unknown>) => void;
      set: (path: string, data: Record<string, unknown>) => void;
    }) => Promise<T>) => {
      return fn({
        get: getDoc,
        create: (path, data) => {
          store.set(path, structuredClone(data));
        },
        set: (path, data) => {
          store.set(path, structuredClone(data));
        },
      });
    },
  };
  return api;
}

test('getAuthorPortalProfile returns workspaceActivated=false for unactivated account and true for active workspace', async () => {
  const db = createMemoryDb({
    'author_accounts/uid-active': {
      firebaseUid: 'uid-active',
      authorId: 'AUTH-1',
      status: 'active',
      authorWorkspaceEligible: true,
      roles: ['author'],
      verifiedEmail: 'author@example.com',
    },
    'crm_authors/AUTH-1': {
      id: 'AUTH-1',
      name: 'Active Author',
      email: 'author@example.com',
      registrationSource: 'online_request',
    },
  });
  const identity = createCentralIdentityService({ db });
  const exp = Date.now() + 60_000;

  const unactivated = await identity.getAuthorPortalProfile({
    uid: 'uid-new',
    email: 'new@example.com',
    emailVerified: true,
    tokenExpiresAtMs: exp,
    role: 'customer',
  });
  assert.equal(unactivated.workspaceActivated, false);

  const active = await identity.getAuthorPortalProfile({
    uid: 'uid-active',
    email: 'author@example.com',
    emailVerified: true,
    tokenExpiresAtMs: exp,
    role: 'author',
    authorId: 'AUTH-1',
  });
  assert.equal(active.workspaceActivated, true);
});

test('listMyAgreementRequests discovers Admin-created requests by authorId for verified linked authors and includes Step 2.1 summary fields', async () => {
  const db = createMemoryDb({
    'author_accounts/uid-linked': {
      firebaseUid: 'uid-linked',
      authorId: 'AUTH-LINKED',
      status: 'active',
      authorWorkspaceEligible: true,
      identityProofMethod: 'invitation_acceptance',
      identityVerifiedAt: '2026-01-01T00:00:00.000Z',
      linkedPublishingRequestIds: [],
      roles: ['author'],
      verifiedEmail: 'linked@example.com',
    },
    'publishing_requests/REQ-ADMIN-1': {
      id: 'REQ-ADMIN-1',
      authorId: 'AUTH-LINKED',
      authorName: 'Linked Author',
      authorEmail: 'linked@example.com',
      bookTitle: 'My Admin Created Book',
      stage: 'request_received',
      revision: 1,
      updatedAt: '2026-01-02T00:00:00.000Z',
      manuscriptSummary: 'Hindi poetry, 120 pages',
      selectedPlanSnapshot: {
        planId: 'galaxy',
        planName: 'Galaxy',
        basePricePaise: 1999900,
        includedAuthorCopies: 10,
        royaltyTerms: '100% net profit',
        publishingTimeline: '30 days',
        includedServices: ['ISBN'],
        deliverables: ['Paperback'],
      },
      negotiatedTerms: {
        agreedAmountPaise: 1999900,
        includedAuthorCopies: 12,
        royaltyTerms: '100% net profit',
        publishingTimeline: '25 days',
      },
    },
  });
  const service = createPublishingRequestService({
    db,
    planCatalog: {},
    clock: () => '2026-01-03T00:00:00.000Z',
  });
  const result = await service.listMyAgreementRequests({
    uid: 'uid-linked',
    email: 'linked@example.com',
    emailVerified: true,
    tokenExpiresAtMs: Date.now() + 60_000,
    role: 'author',
    authorId: 'AUTH-LINKED',
  });
  assert.equal(result.requests.length, 1);
  assert.equal(result.requests[0].agreementId, 'REQ-ADMIN-1');
  assert.equal(result.requests[0].bookTitle, 'My Admin Created Book');
  assert.equal(result.requests[0].planName, 'Galaxy');
  assert.equal(result.requests[0].agreedAmountPaise, 1999900);
  assert.equal(result.requests[0].includedAuthorCopies, 12);
  assert.equal(result.requests[0].manuscriptSummary, 'Hindi poetry, 120 pages');
});

test('bookProduction persists backCoverBlurb, authorBio, authorCopiesDispatch, and astralink_store link', async () => {
  const db = createMemoryDb({
    'author_accounts/uid-a': {
      firebaseUid: 'uid-a',
      authorId: 'AUTH-A',
      status: 'active',
      authorWorkspaceEligible: true,
      roles: ['author'],
      authorizedProjectIds: ['PROJ-1'],
    },
    'author_uid_links/uid-a': {
      firebaseUid: 'uid-a',
      authorId: 'AUTH-A',
      status: 'active',
    },
    'projects/PROJ-1': {
      id: 'PROJ-1',
      authorId: 'AUTH-A',
      title: 'Test Book',
      state: 'active',
      editions: [{ id: 'ED-1', format: 'paperback', language: 'Hindi' }],
      versions: [],
      milestones: {},
    },
  });
  const service = createBookProductionService({
    db,
    clock: () => '2026-01-05T10:00:00.000Z',
  });
  const exp = Date.now() + 60_000;
  const authorActor = { uid: 'uid-a', email: 'a@example.com', emailVerified: true, tokenExpiresAtMs: exp, role: 'author', authorId: 'AUTH-A' };
  const adminActor = { uid: 'uid-admin', email: 'admin@example.com', emailVerified: true, tokenExpiresAtMs: exp, role: 'owner_super_admin' };

  const coverUpdated = await service.updateCover(
    authorActor,
    'PROJ-1',
    {
      action: 'save_preferences',
      concept: 'Minimal gold lotus',
      style: 'Literary',
      colors: 'Navy and gold',
      backCoverBlurb: 'An inspiring journey through words.',
      authorBio: 'Award-winning poet from Jaipur.',
    },
    'idem-cover-1',
  );
  assert.equal(coverUpdated.cover.preferences.backCoverBlurb, 'An inspiring journey through words.');
  assert.equal(coverUpdated.cover.preferences.authorBio, 'Award-winning poet from Jaipur.');

  const dispatched = await service.updatePublishing(
    adminActor,
    'PROJ-1',
    {
      action: 'save_author_copies',
      count: 10,
      status: 'dispatched',
      courier: 'BlueDart',
      trackingId: 'BD123456789',
    },
    'idem-copies-1',
  );
  assert.equal(dispatched.publishing.authorCopiesDispatch.count, 10);
  assert.equal(dispatched.publishing.authorCopiesDispatch.status, 'dispatched');
  assert.equal(dispatched.publishing.authorCopiesDispatch.courier, 'BlueDart');
  assert.equal(dispatched.publishing.authorCopiesDispatch.trackingId, 'BD123456789');

  const storeUpdated = await service.updatePublishing(
    adminActor,
    'PROJ-1',
    {
      action: 'save_platform_link',
      platform: 'astralink_store',
      url: 'https://astralink.in/books/test-book',
    },
    'idem-store-1',
  );
  assert.equal(storeUpdated.publishing.platformLinks.astralink_store.status, 'live');
  assert.equal(storeUpdated.publishing.platformLinks.astralink_store.label, 'Astralink Store');
});

test('createPublishingDbAdapter.query falls back cleanly on missing composite index (code 9)', async () => {
  const docs = [
    { id: 'REQ-1', data: () => ({ id: 'REQ-1', authorUid: 'u1', updatedAt: '2026-01-01T00:00:00.000Z' }) },
    { id: 'REQ-2', data: () => ({ id: 'REQ-2', authorUid: 'u1', updatedAt: '2026-01-03T00:00:00.000Z' }) },
    { id: 'REQ-3', data: () => ({ id: 'REQ-3', authorUid: 'u1', updatedAt: '2026-01-03T00:00:00.000Z' }) },
    { id: 'REQ-OTHER', data: () => ({ id: 'REQ-OTHER', authorUid: 'u2', updatedAt: '2026-01-05T00:00:00.000Z' }) },
  ];
  const makeQuery = (filters: Array<[string, string, unknown]> = [], ordered = false) => ({
    where: (f: string, op: string, v: unknown) => makeQuery([...filters, [f, op, v]], ordered),
    orderBy: () => makeQuery(filters, true),
    startAfter: () => makeQuery(filters, ordered),
    limit: (n: number) => ({
      get: async () => {
        if (ordered) {
          throw Object.assign(new Error('The query requires an index.'), { code: 9 });
        }
        const filtered = docs
          .filter((d) =>
            filters.every(([f, op, v]) => op === '==' && (d.data() as Record<string, unknown>)[f] === v),
          )
          .slice(0, n);
        return { docs: filtered };
      },
    }),
  });
  const native = {
    doc: () => ({ get: async () => ({ exists: false }) }),
    collection: () => makeQuery(),
    runTransaction: async <T,>(fn: () => Promise<T>) => fn(),
  };
  const db = createPublishingDbAdapter(native);
  const page1 = await db.query('publishing_requests', {
    filters: { authorUid: 'u1' },
    sort: 'updatedAt',
    direction: 'desc',
    limit: 2,
  });
  assert.deepEqual(
    page1.map((r: Record<string, unknown>) => r.id),
    ['REQ-3', 'REQ-2'],
  );
  const page2 = await db.query('publishing_requests', {
    filters: { authorUid: 'u1' },
    sort: 'updatedAt',
    direction: 'desc',
    after: ['2026-01-03T00:00:00.000Z', 'REQ-2'],
    limit: 2,
  });
  assert.deepEqual(
    page2.map((r: Record<string, unknown>) => r.id),
    ['REQ-1'],
  );
});

test('listMyAgreementRequests discovers authorId requests for active workspace accounts without invitation_acceptance', async () => {
  const db = createMemoryDb({
    'author_accounts/uid-active-ws': {
      firebaseUid: 'uid-active-ws',
      authorId: 'AUTH-WS-1',
      status: 'active',
      authorWorkspaceEligible: true,
      roles: ['author'],
      verifiedEmail: 'isrupsc@gmail.com',
    },
    'publishing_requests/REQ-WS-1': {
      id: 'REQ-WS-1',
      authorId: 'AUTH-WS-1',
      authorName: 'Test Author',
      authorEmail: 'isrupsc@gmail.com',
      bookTitle: 'Active Workspace Book',
      stage: 'request_received',
      revision: 1,
      updatedAt: '2026-01-04T00:00:00.000Z',
      selectedPlanSnapshot: { planId: 'sandbox-zero', planName: 'Testing ₹0', basePricePaise: 0 },
    },
  });
  const service = createPublishingRequestService({ db, planCatalog: {} });
  const result = await service.listMyAgreementRequests({
    uid: 'uid-active-ws',
    email: 'isrupsc@gmail.com',
    emailVerified: true,
    tokenExpiresAtMs: Date.now() + 60_000,
    role: 'author',
    authorId: 'AUTH-WS-1',
  });
  assert.equal(result.requests.length, 1);
  assert.equal(result.requests[0].agreementId, 'REQ-WS-1');
  assert.equal(result.requests[0].bookTitle, 'Active Workspace Book');
});

