import type {AgreementPaymentSummary} from '../../backend/publishingOperations.ts';

type CheckoutSummary = Pick<AgreementPaymentSummary,
  'status' | 'outstandingPaise' | 'paymentMode' | 'isInternalTestRecord' | 'razorpayTestBalance' | 'razorpayLink'>;

export function authorCheckoutHref(data: CheckoutSummary): string | null {
  const link = data.razorpayLink;
  if (data.status !== 'outstanding' || data.outstandingPaise === null || !(data.outstandingPaise > 0) ||
      data.paymentMode === 'sandbox' || data.paymentMode === 'zero_due_test' ||
      data.isInternalTestRecord || data.razorpayTestBalance || link?.awaitingConfirmation) return null;

  const url = link?.checkoutUrl;
  return url && /^https:\/\/rzp\.io\/(?:rzp|i)\/[A-Za-z0-9_-]{1,128}$/.test(url) ? url : null;
}
