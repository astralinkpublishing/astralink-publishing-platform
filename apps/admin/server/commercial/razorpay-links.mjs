import {digest} from './core.mjs';
import {isInternalTestRecord} from '../publishing-requests/internal-test-plan.mjs';

// Read-only integration. Finance issues the link in the merchant dashboard.
// Neither a redirect nor a provider lookup can settle or activate a project.
export function livePaymentLinks(env, deps, request = fetch) {
  if (env.NODE_ENV !== 'production' || env.ASTRALINK_BACKEND_MODE !== 'production' ||
      env.ALLOW_LIVE_PAYMENTS !== 'true' || env.ASTRALINK_ISOLATED_SANDBOX === 'true' ||
      env.RAZORPAY_TEST_ENABLED === 'true' || env.ASTRALINK_STAGING_CONFIG_PATH || env.FIRESTORE_EMULATOR_HOST || env.FIREBASE_AUTH_EMULATOR_HOST ||
      deps.stagingHealthEndpoint || deps.razorpaySandbox || deps.canonicalSandboxGateway ||
      !/^rzp_live_[a-zA-Z0-9]+$/.test(env.RAZORPAY_LIVE_KEY_ID ?? '') || !env.RAZORPAY_LIVE_KEY_SECRET) return null;
  const authorization = 'Basic ' + Buffer.from(env.RAZORPAY_LIVE_KEY_ID+':'+env.RAZORPAY_LIVE_KEY_SECRET).toString('base64');
  async function read(path) {
    const response = await request('https://api.razorpay.com/v1/'+path, {
      headers:{Authorization:authorization,Accept:'application/json'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(4000),
    });
    if (!response.ok) return null;
    return response.json();
  }
  return async (summary, staff, paymentId = null) => {
    const {agreementId,agreementRevision,projectId,agreedTotalPaise,paidPaise,outstandingPaise} = summary;
    const reference = 'AL'+digest([agreementId,agreementRevision,projectId,agreedTotalPaise]).slice(0,32);
    if (staff && paymentId===null) return {reference};
    try {
      const {payment_links:links} = await read('payment_links/?reference_id='+reference);
      if (!Array.isArray(links) || links.length!==1) return null;
      const link=links[0];
      if (link.reference_id!==reference || (summary.razorpayLinkId && summary.razorpayLinkId!==link.id) || !/^plink_[a-zA-Z0-9]+$/.test(link.id) ||
          link.currency!=='INR' || link.amount!==agreedTotalPaise ||
          !Number.isSafeInteger(link.amount_paid) || link.amount_paid<0 || link.amount_paid>link.amount ||
          !Number.isSafeInteger(link.expire_by) || link.expire_by<0) return null;
      if (paymentId!==null) {
        if (!staff || !/^pay_[a-zA-Z0-9]{1,64}$/.test(paymentId) ||
            !/^order_[a-zA-Z0-9]+$/.test(link.order_id) || !['paid','partially_paid'].includes(link.status)) return null;
        const payment=await read('payments/'+paymentId);
        if (!payment || payment.id!==paymentId || payment.order_id!==link.order_id ||
            payment.currency!=='INR' || payment.status!=='captured' || payment.captured!==true ||
            payment.amount_refunded!==0 || payment.refund_status!=null || payment.disputed ||
            !Number.isSafeInteger(payment.amount) || payment.amount<=0 ||
            payment.amount>outstandingPaise || payment.amount+paidPaise>link.amount_paid) return null;
        return {amount:payment.amount,linkId:link.id,orderId:link.order_id,reference};
      }
      if (link.amount_paid>paidPaise && ['partially_paid','paid'].includes(link.status)) return {awaitingConfirmation:true};
      if (link.cancelled_at || link.expired_at || (link.expire_by && link.expire_by*1000<=Date.now()) ||
          link.amount_paid!==paidPaise || link.amount-link.amount_paid!==outstandingPaise ||
          link.status!==(paidPaise===0?'created':'partially_paid') ||
          typeof link.short_url!=='string' || !/^https:\/\/rzp\.io\/(?:rzp|i)\/[a-zA-Z0-9_-]{1,128}$/.test(link.short_url)) return null;
      return {checkoutUrl:link.short_url};
    } catch { return null; }
  };
}

export function eligibleForLink({request,project,plan,contract}) {
  return Boolean(project && contract && plan && plan.reconciliationStatus==='balanced' &&
    ['authorized_offline','unconfigured_online'].includes(contract.paymentSource) &&
    !contract.zohoEnvironment && !contract.zohoAccountId && plan.status==='outstanding' &&
    plan.paidPaise===(plan.razorpayPaidPaise??0) && plan.paidPaise===(plan.gatewayPaidPaise??0) &&
    plan.outstandingPaise>0 && plan.currency==='INR' && contract.currency==='INR' &&
    !(plan.sandboxPaidPaise>0) &&
    [request,project,contract,plan].every(row=>!isInternalTestRecord(row) &&
      row.paymentEnvironment!=='sandbox' && row.zohoEnvironment!=='sandbox' &&
      row.paymentSource!=='razorpay_test' && row.plan?.source!=='razorpay_test'));
}
