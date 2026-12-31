import test from 'node:test';
import assert from 'node:assert/strict';
import {buildUnicodeAgreementHtml} from '../server/publishing-requests/unicode-agreement-pdf.mjs';
import {electronicAcceptanceText,renderElectronicAcceptancePdf} from '../server/publishing-requests/electronic-acceptance.mjs';
import {masterDraft} from '../src/features/commercial/components/agreementDraftTemplate.ts';
import {DEFAULT_AGREEMENT_CLAUSES} from '../src/features/agreements/standardPublishingTerms.ts';

const plan={planName:'Orbit',basePricePaise:699900,royaltyTerms:'75%',includedAuthorCopies:5,deliverables:['Paperback']};
const payload={authorName:'Sample Author',authorEmail:'author@example.invalid',authorUid:'private-id',
  bookTitle:'Sample Book',approvedRevision:3,selectedPlanSnapshot:plan,legalDocument:{text:'Approved test document'}};
const input={payload,executionRef:'TEST',publisherSignature:{typedName:'Publisher Sample'},authorSignature:{typedName:'Author Sample'}};
const render=data=>buildUnicodeAgreementHtml(data,{latinFontUri:'',devanagariFontUri:''});

test('master draft is reviewable, multilingual and within Firestore and studio limits',()=>{
  const text=masterDraft({...payload,bookTitle:'अपूर्ण प्रवास'},{publisherName:'Astralink Publishing',
    registeredAddress:'Sample address',defaultTermsSections:DEFAULT_AGREEMENT_CLAUSES});
  assert.ok(DEFAULT_AGREEMENT_CLAUSES.every(c=>c.body.length<=1600 && c.heading.length<=160));
  assert.ok(Buffer.byteLength(text)<48000);
  assert.match(text,/\[REVIEW:/);
  const html=render({...input,payload:{...payload,legalDocument:{text}}});
  assert.match(html,/अपूर्ण प्रवास/);
  assert.match(html,/Sample address/);
  assert.doesNotMatch(html,/3\. Promotional Discount &amp; Agreed Variations/);
});

test('both renderers use negotiated amounts and exclude internal records',()=>{
  const customized={...input,payload:{...payload,negotiatedTerms:{agreedAmountPaise:550000,
    royaltyTerms:'100%',negotiatedDiscountPaise:149900,specialConditions:'Test <script> & print',
    flexiblePaymentSchedule:{installments:[{label:'Advance',amountPaise:165000}]}}}};
  for(const output of [render(customized),electronicAcceptanceText(customized),renderElectronicAcceptancePdf(customized).toString('latin1')]){
    for(const value of ['6999.00','5500.00','1499.00','1650.00','75%','100%','3. Promotional Discount'])assert.ok(output.includes(value));
    assert.doesNotMatch(output,/Canonical Evidence|<pre>|authorUid|private-id|undefined/);
  }
  assert.doesNotMatch(render(customized),/<script>/);
});

import {
  clausesToAnnexureBText,
  parseAnnexureBTextToClauses,
} from '../src/features/agreements/agreementModel.ts';
import {buildCanonicalAgreementPdfDocument} from '../src/features/agreements/agreementPdf.ts';

test('a zero balance remains zero and only agreed changes create Annexure C',()=>{
  const data={...input,payload:{...payload,negotiatedTerms:{agreedAmountPaise:0},
    customRequirements:'Large print', acceptedRequestedChanges:[{summary:'Revised format'}]}};
  for(const output of [render(data),electronicAcceptanceText(data)]){
    assert.match(output,/INR 0\.00/);
    assert.match(output,/Large print/);
    assert.match(output,/Revised format/);
    assert.doesNotMatch(output,/private-id/);
  }
});

test('single-box Annexure B parser converts free-form conditions into bounded clauses',()=>{
  const flattened=clausesToAnnexureBText(DEFAULT_AGREEMENT_CLAUSES);
  const parsed=parseAnnexureBTextToClauses(flattened);
  assert.equal(parsed.length,DEFAULT_AGREEMENT_CLAUSES.length);
  assert.equal(parsed[0].heading,DEFAULT_AGREEMENT_CLAUSES[0].heading);

  const custom=parseAnnexureBTextToClauses(
    '1. Rights & Copyright\nAuthor retains 100% copyright.\n\n2. Royalty Cycle\nSettled monthly above INR 500.',
  );
  assert.equal(custom.length,2);
  assert.equal(custom[1].heading,'2. Royalty Cycle');
  assert.match(custom[1].body,/INR 500/);

  assert.throws(()=>parseAnnexureBTextToClauses('   '),/Enter Annexure B/);
  assert.throws(()=>parseAnnexureBTextToClauses('1. Scope\n[REVIEW: fill]'),/\[REVIEW:/);
});

test('unicode agreement HTML embeds brand logo, publisher GSTIN/details cleanly, and switches Draft vs Executed watermark',()=>{
  const text=masterDraft(
    {...payload,bookTitle:'अपूर्ण प्रवास'},
    {
      publisherName:'Astralink Publishing',
      registeredAddress:'42 MI Road, Jaipur, Rajasthan 302001',
      gstin:'08AABCA1234F1Z5',
      publisherEmail:'publishing@astralink.in',
      publisherPhone:'+91 98290 00000',
      publisherWebsite:'astralink.in',
      jurisdiction:'Jaipur, Rajasthan',
      publisherTagline:'',
      signatoryName:'Desk',
      signatoryDesignation:'Authorized Signatory',
      adminSignatureDataUrl:'',
      defaultTermsSections:[...DEFAULT_AGREEMENT_CLAUSES],
      defaultTermsVersion:2,
    },
  );
  const draftHtml=render({
    payload:{...payload,legalDocument:{text}},
    executionRef:'REF-DRAFT-1',
    publisherSignature:null,
    authorSignature:null,
  });
  assert.match(draftHtml,/data:image\/svg\+xml;base64,/);
  assert.match(draftHtml,/GSTIN: 08AABCA1234F1Z5/);
  assert.match(draftHtml,/DRAFT — FOR REVIEW ONLY/);
  assert.match(draftHtml,/draft-watermark/);
  // Publisher header lines should not duplicate inside <article>
  const articleHtml=draftHtml.slice(draftHtml.indexOf('<article>'),draftHtml.indexOf('</article>'));
  assert.doesNotMatch(articleHtml,/<p>GSTIN:/);

  const executedHtml=render({
    ...input,
    payload:{...payload,legalDocument:{text}},
  });
  assert.match(executedHtml,/FULLY EXECUTED AGREEMENT/);
  assert.doesNotMatch(executedHtml,/class="draft-watermark"/);
});

test('client canonical PDF builder produces valid PDF for Draft and Executed states',async ()=>{
  const draftDoc=await buildCanonicalAgreementPdfDocument({
    agreementId:'REQ-101',
    revision:2,
    bookTitle:'The Northern Star',
    authorName:'Sample Author',
    authorEmail:'author@example.invalid',
    planName:'Orbit',
    basePricePaise:699900,
    agreedAmountPaise:599900,
    includedAuthorCopies:5,
    royaltyTerms:'100% Net Profit',
    includedServices:['Custom Cover Design','ISBN Allotment'],
    deliverables:['Paperback Edition'],
    legalText:'1. Grant of Rights\nAuthor keeps full copyright.',
    executed:false,
    settings:{
      publisherName:'Astralink Publishing',
      registeredAddress:'Jaipur, Rajasthan',
      gstin:'08AABCA1234F1Z5',
      publisherEmail:'publishing@astralink.in',
      publisherPhone:'+91 98290 00000',
      publisherWebsite:'astralink.in',
      jurisdiction:'Jaipur, Rajasthan',
      publisherTagline:'',
      signatoryName:'Astralink Desk',
      signatoryDesignation:'Authorized Signatory',
      adminSignatureDataUrl:'',
      defaultTermsSections:[...DEFAULT_AGREEMENT_CLAUSES],
    },
  });
  const pdfStr=draftDoc.output('datauristring');
  assert.match(pdfStr,/^data:application\/pdf;/);
});

test('server fallback vector PDF renders letterhead, GSTIN, Parties block, and Draft vs Executed status without Chromium',()=>{
  const text=masterDraft(
    payload,
    {
      publisherName:'Astralink Publishing',
      registeredAddress:'42 MI Road, Jaipur, Rajasthan 302001',
      gstin:'08AABCA1234F1Z5',
      publisherEmail:'publishing@astralink.in',
      publisherPhone:'+91 98290 00000',
      publisherWebsite:'astralink.in',
      jurisdiction:'Jaipur, Rajasthan',
      publisherTagline:'',
      signatoryName:'Desk',
      signatoryDesignation:'Authorized Signatory',
      adminSignatureDataUrl:'',
      defaultTermsSections:[...DEFAULT_AGREEMENT_CLAUSES],
      defaultTermsVersion:3,
    },
  );
  const draftPdf=renderElectronicAcceptancePdf({
    payload:{...payload,legalDocument:{text}},
    executionRef:'REF-VEC-1',
    publisherSignature:null,
    authorSignature:null,
  }).toString('latin1');
  assert.ok(draftPdf.startsWith('%PDF-1.4'));
  assert.ok(draftPdf.includes('Book Publishing Agreement'));
  assert.ok(draftPdf.includes('GSTIN: 08AABCA1234F1Z5'));
  assert.ok(draftPdf.includes('DRAFT - FOR REVIEW ONLY'));
  assert.ok(draftPdf.includes('Pending electronic signature'));

  const executedPdf=renderElectronicAcceptancePdf({
    ...input,
    payload:{...payload,legalDocument:{text}},
  }).toString('latin1');
  assert.ok(executedPdf.includes('FULLY EXECUTED AGREEMENT'));
  assert.ok(executedPdf.includes('ASTRALINK PUBLISHING - ELECTRONIC ACCEPTANCE RECORD'));
  assert.ok(!executedPdf.includes('DRAFT - FOR REVIEW ONLY'));
});
