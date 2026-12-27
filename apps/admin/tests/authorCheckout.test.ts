import assert from 'node:assert/strict';
import test from 'node:test';
import {authorCheckoutHref} from '../src/features/commercial/authorCheckout.ts';

const due = {
  status:'outstanding', outstandingPaise:150000, paymentMode:'offline_recorded_by_staff',
  razorpayLink:{checkoutUrl:'https://rzp.io/i/fixture'}
} as const;

test('only recognized Razorpay checkout URLs are displayed',()=>{
  assert.equal(authorCheckoutHref(due),due.razorpayLink.checkoutUrl);
  const valid='https://rzp.io/rzp/abc-1_2';
  assert.equal(authorCheckoutHref({...due,razorpayLink:{checkoutUrl:valid}}),valid);
  for (const checkoutUrl of [undefined,'http://rzp.io/i/test','https://rzp.io.example/i/test',valid+'?redirect=x']) {
    assert.equal(authorCheckoutHref({...due,razorpayLink:{checkoutUrl}}),null);
  }
});

test('pending confirmation overrides a returned checkout URL',()=>{
  assert.equal(authorCheckoutHref({...due,razorpayLink:{...due.razorpayLink,awaitingConfirmation:true}}),null);
});

test('only a positive outstanding commercial balance can expose checkout',()=>{
  for (const status of ['settled','reconciliation_required','awaiting_project','awaiting_schedule'] as const)
    assert.equal(authorCheckoutHref({...due,status}),null);
  for (const outstandingPaise of [0,-1,null])
    assert.equal(authorCheckoutHref({...due,outstandingPaise}),null);
  for (const paymentMode of ['sandbox','zero_due_test'] as const)
    assert.equal(authorCheckoutHref({...due,paymentMode}),null);
  assert.equal(authorCheckoutHref({...due,isInternalTestRecord:true}),null);
  assert.equal(authorCheckoutHref({...due,razorpayTestBalance:{status:'issued',paidPaise:0,outstandingPaise:100}}),null);
});
