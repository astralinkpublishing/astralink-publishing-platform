import { createHash, randomUUID } from 'node:crypto';
import { BackendHttpError } from './auth.mjs';

/**
 * Reusable transaction, optimistic concurrency, idempotency, audit-redaction,
 * and fail-closed external integration primitives for Astralink Admin 30 backend services.
 */

const SENSITIVE_KEY_RE =
  /(token|secret|password|authorization|credential|cookie|api[-_]?key|card|cvv|pan|upi|bank|iban|account[-_]?number|manuscript[-_]?body|raw[-_]?manuscript|raw[-_]?content|private[-_]?key)/i;

export function redactAuditMetadata(input) {
  const walk = (val, depth) => {
    if (depth > 5) return '[REDACTED_DEPTH]';
    if (val === null || val === undefined) return val;
    if (typeof val === 'string') {
      if (val.startsWith('Bearer ') || val.length > 500) return '[REDACTED]';
      return val;
    }
    if (typeof val === 'number' || typeof val === 'boolean') return val;
    if (Array.isArray(val)) return val.slice(0, 50).map((item) => walk(item, depth + 1));
    if (typeof val === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(val)) {
        out[k] = SENSITIVE_KEY_RE.test(k) ? '[REDACTED]' : walk(v, depth + 1);
      }
      return out;
    }
    return '[REDACTED]';
  };
  return walk(input ?? {}, 0);
}

export function hashPayloadCanonical(value) {
  const canonicalize = (v) => {
    if (v === null) return 'null';
    if (typeof v === 'boolean' || typeof v === 'number' || typeof v === 'string') {
      return JSON.stringify(v);
    }
    if (Array.isArray(v)) return `[${v.map(canonicalize).join(',')}]`;
    if (typeof v === 'object') {
      const keys = Object.keys(v)
        .filter((k) => v[k] !== undefined)
        .sort();
      return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalize(v[k])}`).join(',')}}`;
    }
    return 'null';
  };
  return createHash('sha256').update(canonicalize(value)).digest('hex');
}

export function assertExpectedRevision(currentRevision, expectedRevision, entityLabel = 'Record') {
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) {
    throw new BackendHttpError(
      400,
      'INVALID_EXPECTED_REVISION',
      `${entityLabel} expectedRevision must be a positive integer.`,
    );
  }
  if (currentRevision !== expectedRevision) {
    throw new BackendHttpError(
      409,
      'REVISION_CONFLICT',
      `${entityLabel} revision conflict: expected ${expectedRevision}, current is ${currentRevision}.`,
      { expectedRevision, currentRevision },
    );
  }
}

/**
 * Deterministic transactional in-memory Firestore adapter for isolated tests and
 * emulator-equivalent verification.
 *
 * Unlike naive maps, `runTransaction` snapshots all collections before executing
 * and commits atomically ONLY if the callback resolves without error. If ANY step
 * throws (including simulated write failures), all staged mutations are rolled back.
 */
export function createTransactionalFirestoreAdapter(initialDocs = {}, options = {}) {
  if (process.env.NODE_ENV==='production' || ['emulator','staging','production'].includes(process.env.ASTRALINK_BACKEND_MODE)) throw new Error('In-memory persistence is for isolated unit tests only.');
  const store = new Map();
  for (const [path, value] of Object.entries(initialDocs)) {
    store.set(path, structuredClone(value));
  }

  let failOnWritePath = options.failOnWritePath ?? null;
  let txQueue = Promise.resolve();

  const makeSnap = (path, map) => {
    const exists = map.has(path);
    return {
      id: path.split('/').pop(),
      path,
      exists,
      data: () => (exists ? structuredClone(map.get(path)) : undefined),
    };
  };

  return {
    setFailOnWritePath(path) {
      failOnWritePath = path;
    },

    async getDoc(path) {
      return makeSnap(path, store);
    },

    async listCollection(collectionName) {
      const prefix = `${collectionName}/`;
      const results = [];
      for (const [path, value] of store.entries()) {
        if (path.startsWith(prefix) && !path.slice(prefix.length).includes('/')) {
          results.push({ id: path.slice(prefix.length), path, data: structuredClone(value) });
        }
      }
      return results;
    },

    async query(collection,{filters,sort,direction,after,limit,range={}}) {
      const sign=direction==='desc'?-1:1;
      const compare=(a,b)=>a===b?0:(a>b?1:-1)*sign;
      return (await this.listCollection(collection)).map(r=>r.data)
        .filter(r=>Object.entries(filters).every(([k,v])=>r[k]===v))
        .filter(r=>Object.entries(range).every(([k,v])=>({lt:r[sort]<v,lte:r[sort]<=v,gt:r[sort]>v,gte:r[sort]>=v})[k]))
        .sort((a,b)=>(sort==='__name__'?0:compare(a[sort],b[sort]))||compare(a.id,b.id))
        .filter(r=>!after || (compare(r[sort],after[0])||compare(r.id,after[1]))>0).slice(0,limit);
    },
    async runTransaction(fn) {
      const execute = async () => {
        // Stage copy for atomic all-or-nothing commit
        const staged = new Map();
        for (const [k, v] of store.entries()) {
          staged.set(k, structuredClone(v));
        }

        const tx = {
          async get(path) {
            return makeSnap(path, staged);
          },
          set(path, data) {
            if (failOnWritePath && path.startsWith(failOnWritePath)) {
              throw new BackendHttpError(
                500,
                'TRANSACTION_WRITE_FAILED',
                `Simulated write failure on "${path}".`,
              );
            }
            staged.set(path, structuredClone(data));
          },
          create(path, data) {
            if (staged.has(path)) {
              throw new BackendHttpError(
                409,
                'ALREADY_EXISTS',
                `Document "${path}" already exists.`,
              );
            }
            tx.set(path, data);
          },
          delete(path) {
            staged.delete(path);
          },
        };

        // If fn throws, `store` is untouched -> complete rollback
        const result = await fn(tx);

        store.clear();
        for (const [k, v] of staged.entries()) {
          store.set(k, v);
        }
        return result;
      };

      const run = txQueue.then(execute, execute);
      txQueue = run.then(
        () => undefined,
        () => undefined,
      );
      return run;
    },

    snapshotAll() {
      const out = {};
      for (const [k, v] of store.entries()) {
        out[k] = structuredClone(v);
      }
      return out;
    },
  };
}

/**
 * Atomic idempotency helper executed inside an open transaction.
 * - First execution stores `{ payloadHash, response, createdAt }` under `idempotency_keys/{scope}:{key}`.
 * - Retried execution with matching payloadHash returns the original stored response without re-running mutations.
 * - Retried execution with a DIFFERENT payloadHash fails with `409 IDEMPOTENCY_PAYLOAD_MISMATCH`.
 */
export async function executeIdempotentInTransaction({
  tx,
  scope,
  idempotencyKey,
  payloadHash,
  nowIso,
  actorUid,
  execute,
}) {
  const cleanKey = typeof idempotencyKey === 'string' ? idempotencyKey.trim() : '';
  if (!cleanKey || cleanKey.length > 128 || !/^[A-Za-z0-9._:-]+$/.test(cleanKey)) {
    throw new BackendHttpError(
      400,
      'INVALID_IDEMPOTENCY_KEY',
      'A valid Idempotency-Key (alphanumeric, ., _, :, -) is required.',
    );
  }

  const keyPath = `idempotency_keys/${hashPayloadCanonical([scope,actorUid,cleanKey])}`;
  const existingSnap = await tx.get(keyPath);
  if (existingSnap.exists) {
    const existing = existingSnap.data();
    if (existing.payloadHash !== payloadHash) {
      throw new BackendHttpError(
        409,
        'IDEMPOTENCY_PAYLOAD_MISMATCH',
        'Idempotency key was already used with a different request payload.',
      );
    }
    return {
      replayed: true,
      result: structuredClone(existing.result),
    };
  }

  const result = await execute();
  tx.create(keyPath, {
    schemaVersion: '1.0.0',
    scope,
    idempotencyKey: cleanKey,
    payloadHash,
    actorUid,
    createdAt: nowIso,
    result: structuredClone(result),
  });

  return {
    replayed: false,
    result,
  };
}

/**
 * Writes an append-only, server-timestamped, redacted audit event inside a transaction.
 */
export function appendAuditEventInTransaction(
  tx,
  {
    collection = 'publishing_request_audit_logs',
    entityType,
    entityId,
    action,
    actor,
    requestId = null,
    idempotencyKey = null,
    occurredAt,
    metadata = {},
  },
) {
  const eventId = `AUD-${randomUUID()}`;
  const record = {
    schemaVersion: '1.0.0',
    id: eventId,
    entityType,
    entityId,
    action,
    actorUid: actor.uid,
    actorRole: actor.role,
    actorEmail: actor.email ?? null,
    requestId,
    idempotencyKey,
    occurredAt,
    metadata: redactAuditMetadata(metadata),
  };
  tx.create(`${collection}/${eventId}`, record);
  return record;
}

/**
 * Fail-closed stubs for external commerce & finance systems (Medusa, Zoho Payments, Zoho Books).
 * Never simulate real transactions or claim live sync in connected mode.
 */
export function createFailClosedExternalAdapters() {
  const fail = (service, operation) => {
    throw new BackendHttpError(
      503,
      'INTEGRATION_NOT_CONFIGURED',
      `${service} integration is not configured for "${operation}". Failing closed.`,
    );
  };

  return {
    medusa: {
      syncEditionVariant: async () => fail('Medusa', 'syncEditionVariant'),
      createAuthorCopyOrder: async () => fail('Medusa', 'createAuthorCopyOrder'),
    },
    zohoPayments: {
      createPaymentLink: async () => fail('Zoho Payments', 'createPaymentLink'),
      verifyPaymentWebhook: async () => fail('Zoho Payments', 'verifyPaymentWebhook'),
    },
    zohoBooks: {
      issueInvoice: async () => fail('Zoho Books', 'issueInvoice'),
      recordVerifiedReceipt: async () => fail('Zoho Books', 'recordVerifiedReceipt'),
    },
  };
}

