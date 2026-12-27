import express from 'express';
import { existsSync } from 'node:fs';
import path from 'node:path';

/** Serve the staff SPA separately from Main. Authentication stays in the Admin
 * client and existing Firebase/API authorization; mounting is not a login. */
export function mountAdmin(app: express.Application, dist: string) {
  const entry = path.join(dist, 'index.html');
  app.get(/^\/admin$/, (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.redirect(308, '/admin/' + req.originalUrl.slice(req.path.length));
  });
  app.use('/admin/', express.static(dist, { index: false, redirect: false }));
  app.get('/admin/*', (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!req.accepts('html') || path.extname(req.path) || req.path.startsWith('/admin/assets/')) {
      return res.sendStatus(404);
    }
    if (!existsSync(entry)) return res.status(503).send('Admin workspace is unavailable.');
    return res.sendFile(entry);
  });
  // Never allow asset or non-navigation requests to fall through to Main.
  app.use('/admin/', (_req, res) => res.sendStatus(404));
}
