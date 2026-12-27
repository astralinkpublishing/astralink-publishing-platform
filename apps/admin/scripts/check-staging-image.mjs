import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {verifyStagingChromium} from '../server/publishing-requests/agreement-chromium.mjs';
import {createUnicodeAgreementPdfRenderer} from '../server/publishing-requests/unicode-agreement-pdf.mjs';

const fromServer=createRequire(new URL('../server/package.json',import.meta.url));
for(const name of ['app','auth','firestore','storage'])fromServer('firebase-admin/'+name);
await import('../server/publishing-requests/runtime.mjs');
await import('../src/features/royalties/royaltyModel.ts');
console.log('Server and Firebase modules loaded offline');
const latinFontPath='/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf';
const devanagariFontPath='/usr/share/fonts/truetype/noto/NotoSansDevanagari-Regular.ttf';
createUnicodeAgreementPdfRenderer({latinFontPath,devanagariFontPath,chromiumSandbox:true});
for(const [path,sample] of [[latinFontPath,'Author'],[devanagariFontPath,'लेखक']]){
  const ranges=execFileSync('fc-query',['--format=%{charset}',path],{encoding:'utf8'}).trim().split(/\s+/)
    .map(range=>range.split('-').map(x=>parseInt(x,16)));
  if(readFileSync(path).readUInt32BE(0)!==65536||![...sample].every(ch=>
    ranges.some(([a,b=a])=>ch.codePointAt(0)>=a&&ch.codePointAt(0)<=b)))throw Error('Missing font coverage');
}
console.log('Latin and Devanagari TrueType samples verified');
if(process.argv[2]!=='--dependencies'){
  await verifyStagingChromium();
  console.log('Chromium offline PDF probe passed');
}
