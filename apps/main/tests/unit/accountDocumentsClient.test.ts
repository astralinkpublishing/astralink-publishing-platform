import {describe,it,expect} from 'vitest';
import {bookRoyaltySummary,verifiedAgreementDocuments,isbnDocuments,isPaymentAcknowledgment,publishedRoyaltyPdfRow,DOCUMENT_FILTERS} from '../../src/features/account/accountDocumentsClient';
import type {CanonicalRequestStatus} from '../../src/features/agreements/canonicalRequestClient';
const signed:CanonicalRequestStatus={agreementId:'ag_1',bookTitle:'Book',planName:'Nova',status:'completed',progress:{milestone:'signed',executionVerified:true,executionRef:'execution_1'}};
describe('common documents record gates',()=>{
 it('shows all six filters and deduplicates only verified executed agreements',()=>{
  expect(Object.keys(DOCUMENT_FILTERS)).toEqual(['all','invoice','agreement','isbn','payment','royalty']);
  expect(verifiedAgreementDocuments([signed,signed,{...signed,agreementId:'draft',status:'ready'},{...signed,agreementId:'unsigned',progress:undefined}])).toHaveLength(1);
 });
 it('requires an issued ISBN and an actual protected file reference',()=>{
  const project={id:'book_1',title:'Book'};
  expect(isbnDocuments(project,{ready:{status:'isbn_received',allotmentFileId:'file_1'},pending:{status:'pending',allotmentFileId:'file_2'},missing:{status:'isbn_received'}}).map(row=>row.id)).toEqual(['isbn:book_1:ready']);
 });
 it('does not convert invoice data or another agreement into an acknowledgment',()=>{
  const row={id:'pay_1',agreementId:'ag_1',kind:'payment_acknowledgment',isTaxDocument:false,amountPaise:10000,recordedAt:'2026-12-13',method:'offline',status:'recorded'};
  expect(isPaymentAcknowledgment(row,'ag_1','pay_1')).toBe(true);
  expect(isPaymentAcknowledgment({...row,isTaxDocument:true},'ag_1')).toBe(false);
  expect(isPaymentAcknowledgment(row,'ag_2')).toBe(false);
  expect(isPaymentAcknowledgment(row,'ag_1','pay_2')).toBe(false);
 });
 it('requires explicit royalty publication and never infers format counts',()=>{
  const row={id:'roy_1',projectId:'book_1',period:'2026-11',channel:'amazon',units:5,amount:30000,status:'Pending',publishedToAuthor:true};
  expect(publishedRoyaltyPdfRow({...row,publishedToAuthor:false},'Book')).toBeNull();
  const transfer={paymentDate:'2026-12-03',utrReference:'REF-123456'};
  expect(publishedRoyaltyPdfRow({...row,...transfer,status:'Paid'},'Book')).toMatchObject(transfer);
  expect(publishedRoyaltyPdfRow({...row,...transfer},'Book')).toEqual({bookTitle:'Book',period:'2026-11',channel:'amazon',units:5,amount:30000,status:'Pending'});
 });
});

describe('book royalty summary', () => {
  const row = { id:'r1', authorId:'a1', projectId:'p1', units:3, amount:12555, status:'Paid',
    period:'2026-11', channel:'Amazon', publishedToAuthor:true };
  it('separates payouts from pending amounts across channels', () => {
    expect(bookRoyaltySummary([row, {...row,id:'r2',status:'Processing',amount:2000},
      {...row,id:'r3',status:'Pending',amount:1000}], 'a1', 'p1')).toEqual({units:9,paid:12555,pending:3000});
  });
  it('never counts another author, another book or an unpublished draft', () => {
    expect(bookRoyaltySummary([{...row,authorId:'a2'}, {...row,projectId:'p2'},
      {...row,publishedToAuthor:false}, {...row,publishedToAuthor:undefined}], 'a1', 'p1')).toBeNull();
  });
  it('withholds ambiguous totals', () => {
    expect(bookRoyaltySummary([row,row], 'a1', 'p1')).toBeNull();
    expect(bookRoyaltySummary([row,{...row,id:'r2',status:'unknown'}], 'a1', 'p1')).toBeNull();
  });
});
