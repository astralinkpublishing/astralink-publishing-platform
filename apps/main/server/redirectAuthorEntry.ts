import type {RequestHandler} from 'express';
import {canonicalMountedAuthorHref, publishingSignInHref} from '../src/lib/unifiedAccountRoutes';

export const redirectAuthorEntry: RequestHandler = (req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const target = canonicalMountedAuthorHref(req.path, req.originalUrl.slice(req.path.length), '');
  if (!target || !req.accepts('html')) return next();
  res.setHeader('Cache-Control', 'no-store');
  res.redirect(302, target);
};

// Keep old bookmarks working without touching Firebase action links or other account tabs.
export const redirectPublishingSignIn: RequestHandler = (req, res, next) => {
  res.setHeader('Cache-Control', 'private, no-store');
  const source = new URL(req.originalUrl, 'https://account.invalid');
  const params = source.searchParams;
  if (params.size !== 1 || !params.has('next') || !req.accepts('html')) return next();
  const target = publishingSignInHref(params.get('next') ?? '', source.origin);
  if (target === '/account') return next();
  res.redirect(302, target);
};
