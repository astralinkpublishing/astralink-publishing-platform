import { expect, it } from 'vitest';
import { nextInstallment, paymentSettled } from '../../src/components/account/PublishingJourney';
import { publishingSectionHref, readPublishingAgreement } from '../../src/lib/unifiedAccountRoutes';

it('keeps the signed ledger authoritative when a payment was already confirmed', () => {
  const partial = { projectId:'P', status:'outstanding', agreedTotalPaise:1000, paidPaise:500, outstandingPaise:500 };
  expect(paymentSettled(partial,true)).toBe(false);
  const paid = {...partial, paidPaise:1000, outstandingPaise:0};
  expect(paymentSettled({...paid,status:'reconciliation_required'},true)).toBe(false);
  expect(paymentSettled({...paid,status:'settled'},false)).toBe(true);
});

it('shows the remaining amount of the earliest dated unpaid instalment', () => {
  const rows = [
    {dueDate:'2027-01-01',amountPaise:300,paidPaise:0},
    {dueDate:'2026-11-01',amountPaise:200,paidPaise:200},
    {dueDate:'2026-12-01',amountPaise:500,paidPaise:300},
  ];
  expect(nextInstallment(rows,500)?.amountPaise).toBe(200);
  expect(nextInstallment(rows,100)).toBeUndefined();
  expect(nextInstallment([{...rows[0],dueDate:null}],300)).toBeUndefined();
});

it('scopes agreement links to review and payment screens', () => {
  for (const tab of ['agreements','payments'] as const) {
    const href = publishingSectionHref('/account/publishing/',tab,undefined,'AGR-2');
    expect(readPublishingAgreement(new URL(href,'https://example.org').search)).toBe('AGR-2');
  }
  for (const search of ['?section=projects&agreement=A','?section=payments&agreement=A&agreement=B','?section=agreements&agreement=../A']) {
    expect(readPublishingAgreement(search)).toBeUndefined();
  }
});
