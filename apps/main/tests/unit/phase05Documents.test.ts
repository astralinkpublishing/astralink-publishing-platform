import {expect,it,vi,afterEach} from 'vitest';
import {isPaymentAcknowledgment,loadAccountDocuments,matchesDocument,readPublishedRoyalty} from '../../src/features/account/accountDocumentsClient';
import {nextInstallment} from '../../src/lib/nextInstallment';

afterEach(()=>vi.unstubAllGlobals());

it('searches book, date and type together across scripts',()=>{
  expect(matchesDocument('2026 अपूर्ण INVOICE','GST invoice','अपूर्ण प्रवास','2026-11-02')).toBe(true);
  expect(matchesDocument('paid 2025','paid','2026')).toBe(false);
});

it('accepts matching non-tax acknowledgments and rejects incorrect correction amounts',()=>{
  const row={id:'R',agreementId:'A',kind:'payment_acknowledgment',isTaxDocument:false,amountPaise:5000,
    recordedAt:'2026-11-02',method:'upi',status:'recorded'};
  expect(isPaymentAcknowledgment(row,'A','R')).toBe(true);
  expect(isPaymentAcknowledgment(row,'A','other')).toBe(false);
  expect(isPaymentAcknowledgment({...row,isTaxDocument:true},'A')).toBe(false);
  expect(isPaymentAcknowledgment({...row,correction:{id:'C',amountPaise:2500,recordedAt:'2026-11-03'}},'A')).toBe(false);
});

it('uses only the published author history and rechecks ownership before download',async()=>{
  const royalty={id:'R',authorId:'A',projectId:'P',amount:3600,units:2,period:'2025-01',channel:'Amazon',publishedToAuthor:true,status:'Paid'};
  const page={authorId:'A',projects:[],agreements:[],royalties:[royalty,{...royalty,id:'draft',publishedToAuthor:false},{...royalty,id:'foreign',authorId:'B'}]};
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json(page)));
  const result=await loadAccountDocuments('https://example.test','token',[],true,new AbortController().signal);
  expect(result.rows.map(row=>row.id)).toEqual(['royalty:R']);
  royalty.authorId='B';
  await expect(readPublishedRoyalty('https://example.test','token','R','P','Book')).rejects.toThrow();
});

it('never presents an invalid date, excess installment or unavailable balance as due',()=>{
  const row={amountPaise:400,paidPaise:150,dueDate:'2026-12-30'};
  expect(nextInstallment([row],250)?.amountPaise).toBe(250);
  expect(nextInstallment([row],249)).toBeUndefined();
  expect(nextInstallment([row],NaN)).toBeUndefined();
  expect(nextInstallment([{...row,dueDate:'2026-02-30'}],250)).toBeUndefined();
});
