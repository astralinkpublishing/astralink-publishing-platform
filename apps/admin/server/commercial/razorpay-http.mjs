import {BackendHttpError} from '../foundation/auth.mjs';

export const testWebhookPath = '/api/v1/webhooks/razorpay/test';

export async function handleTestWebhook(req, res, sandbox) {
  const end = status => { res.writeHead(status, {'Cache-Control':'no-store'}); res.end(); };
  if (!sandbox || req.method !== 'POST') return end(404);
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') return end(415);
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 65536) return end(413);
      chunks.push(chunk);
    }
    await sandbox.receive(Buffer.concat(chunks), req.headers);
    end(204);
  } catch (error) {
    end(error instanceof BackendHttpError ? error.status : 503);
  }
}
