import express from 'express';
import { once } from 'node:events';
import { expect, it } from 'vitest';
import { zohoHold, zohoPaymentHold } from '../../server/zohoHold';

it('allows only local order reads through to the authenticated handler during the Zoho hold', async () => {
  const app = express();
  app.use('/payments', zohoPaymentHold, (_req,res) => res.sendStatus(401));
  app.use('/books', zohoHold);
  app.post("/medusa/carts/:cartId/complete", zohoHold);
  const server = app.listen(0,'127.0.0.1');
  try {
    await once(server,'listening');
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw Error('No port');
    const get = (path:string,method='GET') => fetch('http://127.0.0.1:'+addr.port+path,{method});
    for (const path of ['/payments/config','/books/config'])
      expect(await (await get(path)).json()).toEqual({configured:false,paused:true});
    for (const path of ['/payments/orders','/payments/orders/id'])
      expect((await get(path)).status).toBe(401);
    for (const path of ['/payments/sessions','/payments/verify','/payments/webhook','/payments/orders/id/sync-retry','/books/invoices','/medusa/carts/cart/complete'])
      expect((await get(path,'POST')).status).toBe(503);
    expect((await get('/books/invoices/id/pdf')).status).toBe(503);
  } finally { server.close(); }
});
