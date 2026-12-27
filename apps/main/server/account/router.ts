import express from 'express';
import type { Auth } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';
import { FieldPath } from 'firebase-admin/firestore';
import { createHash } from 'node:crypto';
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const validId = (id: unknown): id is string => typeof id === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
const clean = (s: unknown) => typeof s === 'string' ? s.trim() : '';

export function createAccountRouter(auth: Pick<Auth,'verifyIdToken'>, db: Firestore) {
  const router = express.Router();
  // Express 4 needs rejected promises forwarded to the error middleware.
  const route = (fn: (req: express.Request, res: express.Response, next: express.NextFunction) => Promise<unknown>): express.RequestHandler =>
    (req, res, next) => { void fn(req, res, next).catch(next); };
  router.use(route(async (req, res, next) => {
    const token = req.get('Authorization')?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) return res.sendStatus(401);
    try {
      const claims = await auth.verifyIdToken(token, true);
      if (!claims.uid || claims.uid.includes('/')) return res.sendStatus(401);
      res.locals.actor = { uid: claims.uid, verified: claims.email_verified === true };
    } catch { return res.sendStatus(401); }
    next();
  }));
  router.use(express.json({ limit: '272kb', strict: true }));
  router.all('/shopping', (_req, res) => res.sendStatus(410));

  const tickets = db.collection('buyer_support');
  router.use('/staff', route(async (_req, res, next) => {
    const { uid, verified } = res.locals.actor;
    if (!verified) return res.sendStatus(403);
    const staff = (await db.collection('admins').doc(uid).get()).data();
    if (staff?.role !== 'admin' || staff.active !== true) return res.sendStatus(403);
    res.locals.staff = true;
    next();
  }));
  router.get(['/tickets','/staff/tickets'], route(async (req, res) => {
    const scope = res.locals.staff ? tickets : tickets.where('owner','==',res.locals.actor.uid);
    let query = scope.orderBy(FieldPath.documentId(), 'desc');
    const cursor = req.query.before;
    if (cursor !== undefined) {
      if (typeof cursor !== 'string' || !/^\d{13}-[a-f0-9]{32}$/.test(cursor)) return res.sendStatus(400);
      query = query.startAfter(cursor);
    }
    const page = await query.limit(16).get();
    const items = page.docs.slice(0,15).map(doc => {
      const {subject, messages, closed, updated, owner} = doc.data();
      return {id:doc.id, subject, messages, closed, updated, ...(res.locals.staff ? {buyerUid:owner} : {})};
    });
    res.json({items, before:page.size > 15 ? items.at(-1)?.id : null});
  }));
  router.post(['/tickets','/staff/tickets'], route(async (req, res) => {
    const { uid } = res.locals.actor;
    const staff = Boolean(res.locals.staff);
    const { id, requestId, close } = req.body ?? {};
    const text = clean(req.body?.text);
    const subject = clean(req.body?.subject);
    if (!validId(requestId) || !text || text.length > 1600 ||
        (id !== undefined && (typeof id !== 'string' || !/^\d{13}-[a-f0-9]{32}$/.test(id))) ||
        (!id && (staff || !subject || subject.length > 100)) || (close && !staff)) return res.sendStatus(400);
    const now = Date.now();
    const dedup = db.collection('buyer_support_requests').doc(digest(JSON.stringify([uid,staff,requestId])));
    const ref = tickets.doc(id ?? (now + '-' + digest(uid + requestId).slice(0,32)));
    const result = await db.runTransaction(async tx => {
      const prior = await tx.get(dedup);
      if (prior.exists) return { status:200, id:prior.get('ticket') };
      const ticket = (await tx.get(ref)).data();
      if (id && (!ticket || (!staff && ticket.owner !== uid))) return {status:404};
      if (ticket?.closed || (ticket?.messages.length ?? 0) >= 60) return {status:409};
      const message = {from:staff ? 'staff' : 'buyer', text, at:now};
      tx.set(ref, {owner:ticket?.owner ?? uid, subject:ticket?.subject ?? subject,
        updated:now, closed:(staff && close === true) || ticket?.messages.length === 59, messages:[...(ticket?.messages ?? []),message]});
      tx.set(dedup, {ticket:ref.id});
      return {status:200,id:ref.id};
    });
    res.status(result.status).json({id:result.id});
  }));
  router.use(((error, _req, res, _next) => {
    const status = error instanceof RangeError ? 409 : error?.status === 413 ? 413 : error?.status === 400 ? 400 : 503;
    res.status(status).json({error:'Account request could not be processed.'});
  }) as express.ErrorRequestHandler);
  return router;
}
