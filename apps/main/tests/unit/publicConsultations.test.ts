import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { describe, expect, it } from 'vitest';
import { createPublicConsultationsRouter } from '../../server/public/consultationsRouter';

function createFakeFirestore() {
  const store = new Map<string, Record<string, unknown>>();
  const docRef = (key: string) => ({
    id: key.split('/').pop() ?? key,
    _key: key,
    async get() {
      const data = store.get(key);
      return {
        exists: data !== undefined,
        data: () => (data ? structuredClone(data) : undefined),
      };
    },
    async set(data: Record<string, unknown>) {
      store.set(key, structuredClone(data));
    },
  });
  const db = {
    collection: (name: string) => ({
      doc: (id: string) => docRef(`${name}/${id}`),
    }),
    async runTransaction<T>(
      fn: (tx: {
        get: (
          ref: ReturnType<typeof docRef>,
        ) => Promise<{ exists: boolean; data: () => Record<string, unknown> | undefined }>;
        set: (ref: ReturnType<typeof docRef>, data: Record<string, unknown>) => void;
      }) => Promise<T>,
    ) {
      const pending: Array<() => void> = [];
      const tx = {
        get: (ref: ReturnType<typeof docRef>) => ref.get(),
        set: (ref: ReturnType<typeof docRef>, data: Record<string, unknown>) => {
          pending.push(() => {
            store.set(ref._key, structuredClone(data));
          });
        },
      };
      const result = await fn(tx);
      for (const op of pending) op();
      return result;
    },
  };
  return { db, store };
}

async function withServer(router: express.Router, run: (base: string) => Promise<void>) {
  const app = express();
  app.use('/api/public/consultations', router);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  try {
    await run(`http://127.0.0.1:${port}/api/public/consultations`);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  }
}

describe('Public Consultations -> Admin CRM Leads router', () => {
  const validPayload = {
    submissionId: 'APP-1735300000-ABCD1234',
    name: 'Ananya Verma',
    phone: '+91 98290 55443',
    email: 'ananya@example.com',
    preferredLanguage: 'Hindi',
    preferredCallDay: 'Tomorrow',
    preferredTimeSlot: 'Evening (4 PM – 7 PM)',
    manuscriptStatus: 'Writing in progress',
    selectedPlan: 'Infinity (₹18,500)',
    message: 'Want to discuss cover design and Hindi typesetting.',
  };

  it('rejects missing required fields with 400 validation errors', async () => {
    const { db } = createFakeFirestore();
    const router = createPublicConsultationsRouter(db as any);
    await withServer(router, async (base) => {
      const res = await fetch(base, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'A', phone: '123' }),
      });
      expect(res.status).toBe(400);
      expect((await res.json()).code).toBe('VALIDATION_ERROR');
    });
  });

  it('writes a CrmLeadDocumentV1 record with IST follow-up date and audit log, and handles idempotent replay', async () => {
    // 2026-12-27T19:00:00Z == 2026-12-28 00:30 IST (so Tomorrow in IST is 2026-12-29)
    const now = Date.parse('2026-12-27T19:00:00.000Z');
    const { db, store } = createFakeFirestore();
    const router = createPublicConsultationsRouter(db as any, { clock: () => now });

    await withServer(router, async (base) => {
      const first = await fetch(base, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(validPayload),
      });
      expect(first.status).toBe(201);
      const firstBody = await first.json();
      expect(firstBody.created).toBe(true);
      expect(firstBody.leadId).toMatch(/^LEAD-WEB-[A-F0-9]{12}$/);

      const savedLead = store.get(`crm_leads/${firstBody.leadId}`) as Record<string, any>;
      expect(savedLead.source).toBe('website');
      expect(savedLead.stage).toBe('new');
      expect(savedLead.name).toBe('Ananya Verma');
      expect(savedLead.email).toBe('ananya@example.com');
      expect(savedLead.followUpDate).toBe('2026-12-29');
      expect(savedLead.bookTitle).toBe('Consultation · Infinity (₹18,500)');
      expect(savedLead.internalNotes).toContain('Tomorrow · Evening (4 PM – 7 PM) IST');
      expect(savedLead.internalNotes).toContain('Language: Hindi');
      expect(savedLead.events).toHaveLength(1);

      const auditKeys = Array.from(store.keys()).filter((k) => k.startsWith('crm_audit_logs/'));
      expect(auditKeys).toHaveLength(1);

      // Idempotent retry returns 200 without duplicating
      const retry = await fetch(base, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(validPayload),
      });
      expect(retry.status).toBe(200);
      const retryBody = await retry.json();
      expect(retryBody.created).toBe(false);
      expect(retryBody.leadId).toBe(firstBody.leadId);
    });
  });

  it('rate-limits more than 5 distinct callback requests from the same number within 1 hour', async () => {
    const now = Date.parse('2026-12-27T10:00:00.000Z');
    const { db } = createFakeFirestore();
    const router = createPublicConsultationsRouter(db as any, { clock: () => now });

    await withServer(router, async (base) => {
      for (let i = 1; i <= 5; i++) {
        const res = await fetch(base, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...validPayload, submissionId: `APP-LIMIT-${i}0000` }),
        });
        expect(res.status).toBe(201);
      }
      const blocked = await fetch(base, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...validPayload, submissionId: 'APP-LIMIT-60000' }),
      });
      expect(blocked.status).toBe(429);
      expect((await blocked.json()).code).toBe('RATE_LIMITED');
    });
  });
});
