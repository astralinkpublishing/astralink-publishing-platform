import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { describe, expect, it, vi } from 'vitest';
import { buildEmailOtpMessage } from '../../server/auth/emailOtpTemplate';
import { createEmailOtpRouter } from '../../server/auth/emailOtpRouter';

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
    async delete() {
      store.delete(key);
    },
  });
  const db = {
    collection: (name: string) => ({
      doc: (id: string) => docRef(`${name}/${id}`),
    }),
    async runTransaction<T>(
      fn: (tx: {
        get: (ref: ReturnType<typeof docRef>) => Promise<{ exists: boolean; data: () => Record<string, unknown> | undefined }>;
        set: (ref: ReturnType<typeof docRef>, data: Record<string, unknown>) => void;
        delete: (ref: ReturnType<typeof docRef>) => void;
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
        delete: (ref: ReturnType<typeof docRef>) => {
          pending.push(() => {
            store.delete(ref._key);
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

async function withServer(
  router: express.Router,
  run: (baseUrl: string) => Promise<void>,
) {
  const app = express();
  app.use('/api/auth/email-otp', router);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  try {
    await run(`http://127.0.0.1:${port}/api/auth/email-otp`);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  }
}

describe('Email OTP template & router', () => {
  it('renders branded Astralink HTML and plain-text OTP email safely', () => {
    const msg = buildEmailOtpMessage({
      fullName: 'Riya <script>alert(1)</script> Sharma',
      email: ' Riya@Example.com ',
      code: '482917',
      expiresInMinutes: 10,
    });
    expect(msg.to).toBe('riya@example.com');
    expect(msg.subject).toBe('Your Astralink verification code: 482917');
    expect(msg.html).toContain('482 917');
    expect(msg.html).toContain('Astralink Publishing');
    expect(msg.html).toContain('10 minutes');
    expect(msg.html).not.toContain('<script>');
    expect(msg.text).toContain('482 917');
  });

  it('fails closed with 503 when Resend API key is not configured', async () => {
    const { db } = createFakeFirestore();
    const auth = {
      getUserByEmail: vi.fn(),
      createUser: vi.fn(),
    };
    const router = createEmailOtpRouter(auth as any, db as any, { env: {} });
    await withServer(router, async (base) => {
      const res = await fetch(`${base}/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName: 'Aarav Rao', email: 'aarav@example.com' }),
      });
      const body = await res.json();
      expect(res.status).toBe(503);
      expect(body.code).toBe('EMAIL_OTP_NOT_CONFIGURED');
      expect(auth.getUserByEmail).not.toHaveBeenCalled();
    });
  });

  it('rejects already-registered emails during /send', async () => {
    const { db } = createFakeFirestore();
    const auth = {
      getUserByEmail: vi.fn().mockResolvedValue({ uid: 'existing-uid' }),
      createUser: vi.fn(),
    };
    const router = createEmailOtpRouter(auth as any, db as any, {
      env: { ASTRALINK_RESEND_API_KEY: 're_testkey_1234567890' },
    });
    await withServer(router, async (base) => {
      const res = await fetch(`${base}/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName: 'Aarav Rao', email: 'aarav@example.com' }),
      });
      const body = await res.json();
      expect(res.status).toBe(409);
      expect(body.code).toBe('EMAIL_ALREADY_REGISTERED');
    });
  });

  it('sends hashed OTP via Resend, enforces cooldown, verifies once, and creates emailVerified account', async () => {
    let now = 1_700_000_000_000;
    let capturedCode = '';
    const { db, store } = createFakeFirestore();
    const auth = {
      getUserByEmail: vi.fn().mockRejectedValue({ code: 'auth/user-not-found' }),
      createUser: vi.fn().mockResolvedValue({ uid: 'new-author-uid' }),
    };
    const fetcher = vi.fn(async (_url: string, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body ?? '{}'));
      const match = /verification code:\s*(\d{6})/.exec(payload.subject ?? '');
      capturedCode = match?.[1] ?? '';
      return new Response(JSON.stringify({ id: 'resend_msg_1' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const router = createEmailOtpRouter(auth as any, db as any, {
      env: {
        ASTRALINK_RESEND_API_KEY: 're_testkey_1234567890',
        ASTRALINK_EMAIL_FROM: 'no-reply@astralink.in',
      },
      fetcher: fetcher as unknown as typeof fetch,
      clock: () => now,
    });

    await withServer(router, async (base) => {
      // 1. Send OTP
      const sendRes = await fetch(`${base}/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName: 'Meera Nair', email: 'meera@example.com' }),
      });
      expect(sendRes.status).toBe(200);
      expect(capturedCode).toMatch(/^\d{6}$/);
      expect(fetcher).toHaveBeenCalledTimes(1);

      // Plaintext OTP is never stored in Firestore
      const storedRaw = JSON.stringify(Array.from(store.values()));
      expect(storedRaw).not.toContain(capturedCode);

      // 2. Cooldown blocks immediate resend
      const cooldownRes = await fetch(`${base}/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName: 'Meera Nair', email: 'meera@example.com' }),
      });
      expect(cooldownRes.status).toBe(429);
      expect((await cooldownRes.json()).code).toBe('OTP_COOLDOWN');

      // 3. Wrong OTP returns 400 and decrements remaining attempts
      const wrongCode = capturedCode === '000000' ? '111111' : '000000';
      const badVerify = await fetch(`${base}/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Meera Nair',
          email: 'meera@example.com',
          password: 'password123',
          code: wrongCode,
        }),
      });
      const badBody = await badVerify.json();
      expect(badVerify.status).toBe(400);
      expect(badBody.code).toBe('INVALID_OTP');
      expect(badBody.attemptsRemaining).toBe(4);
      expect(auth.createUser).not.toHaveBeenCalled();

      // 4. Correct OTP creates verified Firebase user
      now += 5000;
      const goodVerify = await fetch(`${base}/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Meera Nair',
          email: 'meera@example.com',
          password: 'password123',
          code: capturedCode,
        }),
      });
      expect(goodVerify.status).toBe(201);
      expect(auth.createUser).toHaveBeenCalledWith({
        email: 'meera@example.com',
        password: 'password123',
        displayName: 'Meera Nair',
        emailVerified: true,
      });

      // 5. Replay is rejected because challenge was atomically deleted
      const replay = await fetch(`${base}/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Meera Nair',
          email: 'meera@example.com',
          password: 'password123',
          code: capturedCode,
        }),
      });
      expect(replay.status).toBe(400);
      expect((await replay.json()).code).toBe('OTP_NOT_FOUND');
    });
  });
});
