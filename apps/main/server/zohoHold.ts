import type { RequestHandler } from 'express';

// Preserve authenticated local order history. No provider calls or sync retries.
export const zohoPaymentHold: RequestHandler = (req, res, next) => {
  if (req.method === 'GET' && /^\/orders(?:\/[^/]+)?\/?$/.test(req.path)) return next();
  return zohoHold(req, res, next);
};

export const zohoHold: RequestHandler = (req, res) => {
  if (req.method === 'GET' && req.path === '/config') {
    return res.json({ configured: false, paused: true });
  }
  return res.status(503).json({ code: 'PROVIDER_PAUSED', error: 'This integration is paused.' });
};
