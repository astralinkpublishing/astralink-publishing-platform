import {verifiedAgreementBlob} from '../src/domain/signedAgreementPdf.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createUnicodeAgreementPdfRenderer} from '../server/publishing-requests/unicode-agreement-pdf.mjs';
import {validateSignatureAppearance} from '../server/publishing-requests/electronic-acceptance.mjs';

const {ASTRALINK_PDF_LATIN_FONT:latinFontPath,ASTRALINK_PDF_DEVANAGARI_FONT:devanagariFontPath}=process.env;

test('offline agreement with mixed scripts, distinct marks and long clauses', {
  skip:!latinFontPath&&!devanagariFontPath && 'Requires both local agreement fonts and sandboxed Chromium',
},async()=>{
  const {chromium}=await import('playwright');
  const config={
    latinFontPath,devanagariFontPath,chromiumSandbox:true,
    chromiumLauncher:(options:Parameters<typeof chromium.launch>[0])=>chromium.launch({...options,executablePath:process.env.ASTRALINK_TEST_CHROMIUM}),
  };
  const render=createUnicodeAgreementPdfRenderer(config);
  const signature=(typedName:string,offset:number)=>{
    const bytes=Buffer.alloc(3840);
    for(let i=0;i<60;i++)bytes[(i+10)*40+offset+Math.floor(i/6)]=255;
    return {typedName,approvedCanonicalSha256:'a'.repeat(64),signedAt:'2026-01-01T00:00:00Z',
      appearance:validateSignatureAppearance({format:'mono_bitmap_v1',data:bytes.toString('base64')})};
  };
  const input={executionRef:'TEST-ONLY',evidenceSha256:'b'.repeat(64),
    payload:{authorName:'श्रद्धा शर्मा',bookTitle:'प्रकाशन • Marathi आणि हिन्दी',approvedRevision:1,agreedTotalPaise:125000,
      legalDocument:{text:'English text. पुस्तक प्रकाशन शुल्क ₹1,250 आहे। लेखिका के अधिकार सुरक्षित हैं। '.repeat(80)}},
    authorSignature:signature('श्रद्धा शर्मा',4),publisherSignature:signature('श्री ज्ञानेश्वर पाटील',16)};
  await assert.rejects(render({...input,payload:{...input.payload,bookTitle:'📚'}}),{code:'PDF_SCRIPT_UNSUPPORTED'});
  const pdf=await render(input);
  assert.ok(pdf.subarray(-32).includes('%%EOF'));
  assert.ok((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)??[]).length>1);
  const digest=createHash('sha256').update(pdf).digest('hex');
  const file={name:'TEST-ONLY-rev1.pdf',sha256:digest,base64:pdf.toString('base64')};
  const downloaded=await verifiedAgreementBlob(file,input.executionRef,1);
  assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()),pdf);
  await assert.rejects(verifiedAgreementBlob({...file,sha256:'0'.repeat(64)},input.executionRef,1));
});
