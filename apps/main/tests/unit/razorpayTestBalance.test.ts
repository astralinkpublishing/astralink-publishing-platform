import {expect, it} from 'vitest';
import {paymentSettled,testInvoiceForAgreement} from '../../src/components/account/PublishingJourney';

const row={status:'partially_paid',paidPaise:500000,outstandingPaise:500000,checkoutUrl:'https://rzp.io/rzp/fixture'};
it('offers checkout for a balanced partial test invoice and rejects unrelated URLs',()=>{
  expect(testInvoiceForAgreement(row,1000000)).toEqual(row);
  for(const checkoutUrl of ['https://rzp.io.example.com/i/test','https://rzp.io/i/test?redirect=other','javascript:alert(1)'])
    expect(testInvoiceForAgreement({...row,checkoutUrl},1000000)?.checkoutUrl).toBeUndefined();
});
it('ignores inconsistent or malformed amounts',()=>{
  for(const value of [null,{...row,status:'paid'},{...row,paidPaise:-1},{...row,paidPaise:'500000'}])
    expect(testInvoiceForAgreement(value,1000000)).toBeUndefined();
  expect(testInvoiceForAgreement(row,999)).toBeUndefined();
});
it('removes checkout when paid without treating the agreement as settled',()=>{
  const razorpayTestBalance=testInvoiceForAgreement({...row,status:'paid',paidPaise:1000000,outstandingPaise:0},1000000);
  expect(razorpayTestBalance?.status).toBe('paid');
  expect(razorpayTestBalance?.checkoutUrl).toBeUndefined();
  expect(paymentSettled({projectId:null,status:'outstanding',agreedTotalPaise:1000000,paidPaise:0,outstandingPaise:1000000,razorpayTestBalance},false)).toBe(false);
});

it('rejects an invalid agreement ID before requesting a test invoice',async()=>{
  const {runStagingInvoiceAction}=await import('../../src/features/account/authorProjectWorkspaceClient');
  await expect(runStagingInvoiceAction({apiOrigin:'https://example.invalid',agreementId:'../test',token:'fake',
    agreementRevision:'a'.repeat(64),action:'create'})).rejects.toThrow('Refresh your signed agreement.');
});
