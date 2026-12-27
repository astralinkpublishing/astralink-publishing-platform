import type {Request,Response,RequestHandler} from 'express';

// Express 4 does not forward rejected handler promises.
export function asyncRoute<T extends Request>(handler:(req:T,res:Response)=>Promise<unknown>):RequestHandler {
  return (req,res,next) => { void handler(req as T,res).catch(() => {
    if (res.headersSent) return next(new Error('Upstream service unavailable'));
    res.status(503).json({code:'SERVICE_UNAVAILABLE',error:'The checkout service is temporarily unavailable.'});
  }); };
}
