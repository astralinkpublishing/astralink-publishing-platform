import {createHash, createHmac, timingSafeEqual} from 'node:crypto';
import {BackendHttpError} from '../foundation/auth.mjs';

const digest = value => createHash('sha256').update(value).digest('hex');
const invalid = () => new BackendHttpError(400, 'INVALID_RAZORPAY_EVENT', 'Invalid test notification.');
const events = new Map([['invoice.partially_paid','partially_paid'], ['invoice.paid','paid']]);

// A dashboard-created test invoice has no trusted author reference. Only explicit
// staging configuration may associate it with a particular signed revision.
export function createRazorpaySandbox(db, env, fetchInvoice = fetch) {
  if (env.RAZORPAY_TEST_ENABLED !== 'true') return null;
  let keys;
  try { keys = JSON.parse(env.RAZORPAY_TEST_KEYS); } catch { throw Error('Invalid test credentials'); }
  const secret = env.RAZORPAY_TEST_WEBHOOK_SECRET;
  const invoice = env.RAZORPAY_TEST_INVOICE_ID;
  const amount = Number(env.RAZORPAY_TEST_TOTAL_PAISE);
  const agreement = env.RAZORPAY_TEST_AGREEMENT_ID;
  const revision = env.RAZORPAY_TEST_AGREEMENT_REVISION;
  if (env.ASTRALINK_BACKEND_MODE !== 'staging' ||
      !/^rzp_test_[a-zA-Z0-9]+$/.test(keys?.key_id ?? '') ||
      typeof keys.key_secret !== 'string' || !keys.key_secret.trim() ||
      typeof secret !== 'string' || secret.trim().length < 24 || secret === keys.key_secret ||
      !/^inv_[a-zA-Z0-9]{1,80}$/.test(invoice ?? '') || !Number.isSafeInteger(amount) || amount < 1 ||
      ((agreement || revision) && (!/^[A-Za-z0-9_-]{1,128}$/.test(agreement ?? '') || !/^[a-f0-9]{64}$/.test(revision ?? ''))))
    throw Error('Invalid Razorpay staging configuration');

  const testUid = env.RAZORPAY_TEST_AUTHOR_UID;
  if (testUid && (!/^[A-Za-z0-9_-]{1,128}$/.test(testUid) || agreement))
    throw Error('Use one dedicated staging author without a manual agreement binding');
  const path = 'razorpay_test_invoices/' + invoice;
  const auth = Buffer.from(keys.key_id + ':' + keys.key_secret).toString('base64');
  function snapshot(row) {
    const paid = row?.amount_paid, due = row?.amount_due;
    if (row?.id !== invoice || row.type !== 'invoice' || row.currency !== 'INR' ||
        row.amount !== amount || !Number.isSafeInteger(paid) || !Number.isSafeInteger(due) ||
        paid < 0 || due < 0 || paid + due !== amount ||
        row.status !== (paid === 0 ? 'issued' : due === 0 ? 'paid' : 'partially_paid'))
      throw Error('Unverified invoice balance');
    return {invoiceId:invoice, status:row.status, totalPaise:amount, paidPaise:paid, outstandingPaise:due};
  }

  // The URL comes only from the pinned invoice read with test credentials.
  // Keep it out of Firestore and hide it immediately on any settled snapshot.
  let checkoutUrl;
  async function reconcile(eventPath, minimumPaid = 0, paidEvent = false) {
    if (eventPath && (await db.getDoc(eventPath)).exists) return;
    // Never increment a ledger from notification amounts. Read the cumulative
    // total with test credentials, also covering payments before registration.
    const response = await fetchInvoice('https://api.razorpay.com/v1/invoices/' + invoice, {
      headers:{Authorization:'Basic ' + auth}, signal:AbortSignal.timeout(3000), redirect:'error'
    });
    if (!response.ok) throw Error('Test invoice lookup unavailable');
    const provider = await response.json();
    const balance = snapshot(provider);
    const verifiedUrl = balance.outstandingPaise > 0 && typeof provider.short_url === 'string' &&
      /^https:\/\/rzp\.io\/(?:rzp|i)\/[A-Za-z0-9_-]{1,128}$/.test(provider.short_url)
      ? provider.short_url : undefined;
    if (env.RAZORPAY_TEST_REFERENCE && provider.notes?.test_reference !== env.RAZORPAY_TEST_REFERENCE)
      throw Error('Test invoice reference mismatch');
    if (balance.paidPaise < minimumPaid) throw Error('Invoice update pending');
    await db.runTransaction(async tx => {
      if (eventPath && (await tx.get(eventPath)).exists) return;
      const previous = (await tx.get(path)).data();
      if (previous && previous.totalPaise !== amount) throw Error('Test total changed');
      const checkedAt = new Date().toISOString();
      if (!previous || previous.paidPaise < balance.paidPaise)
        tx.set(path, {...balance, checkedAt, paymentEnvironment:'sandbox', excludeFromCommercialReporting:true});
      if (eventPath) tx.create(eventPath, {invoiceId:invoice, checkedAt, paidPaise:balance.paidPaise});
      if (paidEvent && env.RAZORPAY_TEST_REFERENCE)
        tx.set('razorpay_test_paid/'+invoice,{eventPath,reference:env.RAZORPAY_TEST_REFERENCE,checkedAt});
    });
    checkoutUrl = verifiedUrl;
    return balance;
  }

  function forBinding(binding) {
    return createRazorpaySandbox(db, {...env, RAZORPAY_TEST_AUTHOR_UID:undefined,
      RAZORPAY_TEST_INVOICE_ID:binding.invoiceId, RAZORPAY_TEST_TOTAL_PAISE:String(binding.amount),
      RAZORPAY_TEST_AGREEMENT_ID:binding.agreementId, RAZORPAY_TEST_AGREEMENT_REVISION:binding.revision,
      RAZORPAY_TEST_REFERENCE:binding.reference},fetchInvoice);
  }

  return {
    sync: () => reconcile(null),
    testUid,
    forBinding,
    async issueTestInvoice(amount, reference) {
      if (!testUid || !Number.isSafeInteger(amount) || amount <= 0 || !/^[a-f0-9]{64}$/.test(reference))
        throw invalid();
      const response=await fetchInvoice('https://api.razorpay.com/v1/invoices',{
        method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
        headers:{Authorization:'Basic '+auth,'Content-Type':'application/json'},
        body:JSON.stringify({type:'invoice',currency:'INR',partial_payment:true,
          description:'Astralink publishing sandbox',customer:{name:'Test Author',email:'author@example.com'},
          line_items:[{name:'Test publishing plan',amount,currency:'INR',quantity:1}],
          sms_notify:false,email_notify:false,notes:{test_reference:reference}})
      });
      if(!response.ok)throw Error('Invoice creation unconfirmed');
      const result=await response.json();
      if(!/^inv_[A-Za-z0-9]{1,80}$/.test(result?.id??'') || result.id===invoice || result.type!=='invoice' ||
          result.status!=='issued' || result.currency!=='INR' || result.amount!==amount ||
          result.amount_paid!==0 || result.amount_due!==amount || result.notes?.test_reference!==reference)
        throw Error('Unexpected provider response');
      return result.id;
    },
    async receive(raw, headers) {
      const signature = headers['x-razorpay-signature'];
      if (typeof signature !== 'string' || !/^[a-f0-9]{64}$/i.test(signature) ||
          !timingSafeEqual(createHmac('sha256', secret).update(raw).digest(), Buffer.from(signature,'hex')))
        throw invalid();
      let event;
      try { event = JSON.parse(raw.toString('utf8')); } catch { throw invalid(); }
      if (event?.entity !== 'event') throw invalid();
      if (!events.has(event.event)) return;
      const row = event.payload?.invoice?.entity;
      if (!row?.id) throw invalid();
      if (row.id !== invoice) {
        if (!testUid || !/^inv_[a-zA-Z0-9]{1,80}$/.test(row.id)) return;
        const binding=(await db.getDoc('razorpay_test_bindings/'+digest(testUid))).data();
        if (binding?.uid!==testUid || binding.invoiceId!==row.id || !binding.reference) return;
        return forBinding(binding).receive(raw,headers);
      }
      const id = headers['x-razorpay-event-id'];
      if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(id) ||
          row.status !== events.get(event.event)) throw invalid();
      let expected;
      try { expected = snapshot(row); } catch { throw invalid(); }
      await reconcile('razorpay_test_events/' + digest(invoice + ':' + id), expected.paidPaise, event.event==='invoice.paid');
    },
    async summary(read, id, signedRevision, total, holder = false) {
      if (!agreement || agreement !== id || revision !== signedRevision || amount !== total) return null;
      const row = (await read(path)).data();
      if (!row || row.paymentEnvironment !== 'sandbox' || row.invoiceId !== invoice || row.totalPaise !== amount) return null;
      const {status,paidPaise,outstandingPaise} = row;
      if (!Number.isSafeInteger(paidPaise) || !Number.isSafeInteger(outstandingPaise) ||
          paidPaise < 0 || outstandingPaise < 0 || paidPaise + outstandingPaise !== total ||
          status !== (paidPaise === 0 ? 'issued' : outstandingPaise === 0 ? 'paid' : 'partially_paid')) return null;
      return {status,paidPaise,outstandingPaise,
        ...(holder === true && outstandingPaise > 0 && checkoutUrl ? {checkoutUrl} : {})};
    }
  };
}
