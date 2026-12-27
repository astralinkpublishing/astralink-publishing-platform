import {test,expect,chromium} from '@playwright/test';
import {execFileSync} from 'node:child_process';
import {createUnicodeAgreementPdfRenderer} from '../server/publishing-requests/unicode-agreement-pdf.mjs';

test('Unicode agreement PDF uses local fonts and rejects unsupported characters',async()=>{
  const latin=process.env.ASTRALINK_AGREEMENT_LATIN_FONT_PATH||execFileSync('fc-match',['-f','%{file}','Noto Sans'],{encoding:'utf8'}).trim();
  const deva=process.env.ASTRALINK_AGREEMENT_DEVANAGARI_FONT_PATH||execFileSync('fc-match',['-f','%{file}','Noto Sans Devanagari'],{encoding:'utf8'}).trim();
  const coverage=execFileSync('fc-query',['--format=%{charset}',deva],{encoding:'utf8'});
  const hasDeva=coverage.split(/\s+/).some(range=>{const [a,b=a]=range.split('-').map(x=>parseInt(x,16));return a<=0x915&&b>=0x915;});
  if(process.env.ASTRALINK_REQUIRE_UNICODE_PDF_TEST==='true')expect(hasDeva,'Required Devanagari font is missing').toBe(true);
  else test.skip(!hasDeva&&!process.env.ASTRALINK_AGREEMENT_DEVANAGARI_FONT_PATH,'Install Noto Sans Devanagari for this test.');
  const renderer=createUnicodeAgreementPdfRenderer({latinFontPath:latin,devanagariFontPath:deva,chromium,chromiumSandbox:false});
  const mark=Buffer.alloc(3840);mark.fill(255,100,140);
  const {createHash}=await import('node:crypto');
  const appearance={format:'mono_bitmap_v1',data:mark.toString('base64'),sha256:createHash('sha256').update(mark).digest('hex')};
  const input={payload:{bookTitle:'कर्म आणि प्रवास',authorName:'लेखक',approvedRevision:2,legalDocument:{format:'plain_text',text:'हिंदी अनुबंध। मराठी करार: प्रकाशनासाठी संमती. संयुक्त अक्षर क्ष, ज्ञ, त्र. <script>not executable</script>'}},authorSignature:{role:'author',typedName:'लेखक',approvedCanonicalSha256:'sha256:example',appearance},publisherSignature:{role:'publisher',typedName:'Publisher'},executionRef:'TEST',evidenceSha256:'test'};
  const pdf=await renderer(input);
  expect(pdf.subarray(0,5).toString()).toBe('%PDF-');
  expect(pdf.length).toBeGreaterThan(4000);
  if(process.env.ASTRALINK_REQUIRE_UNICODE_PDF_TEST==='true'){
    const extracted=execFileSync('pdftotext',['-enc','UTF-8','-','-'],{input:pdf,encoding:'utf8'});
    expect(extracted).toContain('ASTRALINK PUBLISHING');
    expect(extracted).toMatch(/[\u0900-\u097f]{2,}/u);
    expect(extracted).toContain('not executable');
    const fonts=execFileSync('pdffonts',['-'],{input:pdf,encoding:'utf8'});
    expect(fonts).toMatch(/Devanagari/i);
  }
  await expect(renderer({...input,payload:{...input.payload,bookTitle:String.fromCodePoint(0x10ffff)}})).rejects.toMatchObject({code:'PDF_SCRIPT_UNSUPPORTED'});
});
