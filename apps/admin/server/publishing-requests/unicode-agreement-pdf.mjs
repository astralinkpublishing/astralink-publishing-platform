import {launchAgreementChromium} from './agreement-chromium.mjs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {BackendHttpError} from '../foundation/auth.mjs';
import {
  commercialSchedule,
  electronicAcceptanceText,
  SIGNATURE_HEIGHT,
  SIGNATURE_WIDTH,
  validatePdfBytes,
  validateSignatureAppearance,
} from './electronic-acceptance.mjs';

const ESCAPE={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,ch=>ESCAPE[ch]);
const isValidFont=bytes=>bytes.length>1024&&bytes.length<=10_000_000&&
  (bytes.subarray(0,4).equals(Buffer.from([0,1,0,0]))||bytes.subarray(0,4).toString('ascii')==='OTTO'||bytes.subarray(0,4).toString('ascii')==='true');

function loadFontDataUri(path,label){
  if(typeof path!=='string'||!path.trim())throw new Error(label+' font path is required for Chromium Unicode PDF rendering.');
  const bytes=readFileSync(path);
  if(!isValidFont(bytes))throw new Error(label+' font is not a valid local TTF/OTF file.');
  return 'data:font/ttf;base64,'+bytes.toString('base64');
}

function loadBrandLogoDataUri(){
  const candidates=[
    fileURLToPath(new URL('../../public/brand/astralink-horizontal.svg',import.meta.url)),
    resolve(process.cwd(),'public/brand/astralink-horizontal.svg'),
    resolve(process.cwd(),'apps/admin/public/brand/astralink-horizontal.svg'),
  ];
  for(const logoPath of candidates){
    try{
      const raw=readFileSync(logoPath,'utf8');
      if(raw.includes('<svg')&&!/<script/i.test(raw)&&raw.length<=64_000){
        return 'data:image/svg+xml;base64,'+Buffer.from(raw,'utf8').toString('base64');
      }
    }catch{
      // Try next candidate path
    }
  }
  return null;
}

function monoBitmapToSvgDataUri(appearance){
  const validated=validateSignatureAppearance(appearance);
  if(validated.sha256!==appearance.sha256){
    throw new BackendHttpError(409,'SIGNATURE_APPEARANCE_TAMPERED','Signature appearance integrity check failed.');
  }
  const bytes=Buffer.from(validated.data,'base64');
  const stride=SIGNATURE_WIDTH/8;
  const rects=[];
  for(let y=0;y<SIGNATURE_HEIGHT;y++){
    let runStart=-1;
    for(let x=0;x<=SIGNATURE_WIDTH;x++){
      const ink=x<SIGNATURE_WIDTH&&Boolean(bytes[y*stride+(x>>3)]&(0x80>>(x&7)));
      if(ink&&runStart<0)runStart=x;
      if(!ink&&runStart>=0){
        rects.push(`<rect x="${runStart}" y="${y}" width="${x-runStart}" height="1"/>`);
        runStart=-1;
      }
    }
  }
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${SIGNATURE_WIDTH}" height="${SIGNATURE_HEIGHT}" viewBox="0 0 ${SIGNATURE_WIDTH} ${SIGNATURE_HEIGHT}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><g fill="#0A2A66">${rects.join('')}</g></svg>`;
  return 'data:image/svg+xml;base64,'+Buffer.from(svg,'utf8').toString('base64');
}

function parseLeadingHeaderMetadata(legalText){
  const meta={
    publisherName:'',
    registeredAddress:'',
    gstin:'',
    email:'',
    phone:'',
    website:'',
    contact:'',
    jurisdiction:'',
  };
  const keyMap={
    'Publisher':'publisherName',
    'Registered address':'registeredAddress',
    'GSTIN':'gstin',
    'Email':'email',
    'Phone':'phone',
    'Website':'website',
    'Contact':'contact',
    'Jurisdiction':'jurisdiction',
  };
  const lines=String(legalText??'').replace(/\r\n?/g,'\n').split('\n');
  let consumed=0;
  let foundAny=false;
  while(consumed<lines.length){
    const raw=lines[consumed].trim();
    if(!raw){
      if(foundAny){
        consumed++;
        continue;
      }
      break;
    }
    const match=raw.match(/^(Publisher|Registered address|GSTIN|Email|Phone|Website|Contact|Jurisdiction):\s*(.+)$/);
    if(!match)break;
    meta[keyMap[match[1]]]=match[2].trim();
    foundAny=true;
    consumed++;
  }
  const bodyLines=foundAny?lines.slice(consumed):lines;
  return {meta,bodyText:bodyLines.join('\n').trim()};
}

function renderSignatureCard(title,sig,isExecuted){
  if(!sig){
    return `<div class="sig-card sig-card-pending">
      <div class="sig-role">${escapeHtml(title)}</div>
      <div class="sig-line"></div>
      <p class="sig-pending">${isExecuted?'Signature not recorded':'Pending electronic signature'}</p>
    </div>`;
  }
  const mark=sig.appearance
    ? `<img class="sig-img" src="${monoBitmapToSvgDataUri(sig.appearance)}" width="220" height="66" alt="${escapeHtml(title)} signature"/>`
    : `<div class="sig-script">${escapeHtml(sig.typedName)}</div>`;
  return `<div class="sig-card">
    <div class="sig-role">${escapeHtml(title)}</div>
    ${mark}
    <div class="sig-name">${escapeHtml(sig.typedName)}</div>
    ${sig.verifiedEmail?`<div class="sig-meta">${escapeHtml(sig.verifiedEmail)}</div>`:''}
    ${sig.signedAt?`<div class="sig-meta">Signed: ${escapeHtml(sig.signedAt)}</div>`:''}
  </div>`;
}

export function buildUnicodeAgreementHtml(input,{latinFontUri,devanagariFontUri}){
  const {payload,authorSignature,publisherSignature,executionRef}=input;

  const logoUri=loadBrandLogoDataUri();
  const isExecuted=Boolean(authorSignature&&publisherSignature);
  const statusLabel=isExecuted
    ?'FULLY EXECUTED AGREEMENT'
    :publisherSignature
      ?'PUBLISHER SIGNED · AWAITING AUTHOR'
      :'DRAFT — FOR REVIEW ONLY';
  const statusClass=isExecuted?'badge-executed':publisherSignature?'badge-signed':'badge-draft';

  const {rows,changes}=commercialSchedule(payload);
  const plan=payload.selectedPlanSnapshot??{};
  const negotiated=payload.negotiatedTerms??payload.agreementTerms??{};
  const servicesList=Array.isArray(plan.includedServices)?plan.includedServices.filter(Boolean):[];
  const deliverablesList=Array.isArray(negotiated.customizedDeliverables)&&negotiated.customizedDeliverables.length
    ?negotiated.customizedDeliverables.filter(Boolean)
    :(Array.isArray(plan.deliverables)?plan.deliverables.filter(Boolean):[]);

  // Render clean bullet lists for services & deliverables outside the compact schedule table
  const compactRows=rows.filter(([k])=>k!=='Included services'&&k!=='Deliverables');
  const table=items=>'<table class="schedule">'+items.map(([k,v])=>
    '<tr><th>'+escapeHtml(k)+'</th><td>'+escapeHtml(v)+'</td></tr>').join('')+'</table>';

  const legal=payload.legalDocument?.text??'';
  const {meta,bodyText}=parseLeadingHeaderMetadata(legal);
  const publisherName=meta.publisherName||'Astralink Publishing';
  const contactLine=[meta.email,meta.phone,meta.website].filter(Boolean).join(' · ')||meta.contact;

  const documentBody=bodyText.split(/\n/).map(line=>{
    const trimmed=line.trim();
    if(!trimmed)return '';
    if(/^(?:Annexure B\b|2\.\s*(?:Annexure|Publishing Rights))/i.test(trimmed))return '';
    const tag=/^\d{1,2}\.\s/.test(trimmed)?'h3':'p';
    return '<'+tag+'>'+escapeHtml(trimmed)+'</'+tag+'>';
  }).filter(Boolean).join('');

  const watermarkHtml=!isExecuted
    ? `<div class="draft-watermark" aria-hidden="true">${publisherSignature?'AWAITING AUTHOR SIGNATURE':'DRAFT — NOT YET EXECUTED'}</div>`
    : '';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:;"/>
<style>
@font-face{font-family:'AstralinkLatin';src:url('${latinFontUri}') format('truetype');font-weight:100 900;font-style:normal;}
@font-face{font-family:'AstralinkDevanagari';src:url('${devanagariFontUri}') format('truetype');font-weight:100 900;font-style:normal;}
@page{size:A4;margin:18mm 18mm 20mm 18mm;}
*{box-sizing:border-box;}
body{margin:0;color:#1C2434;background:#FFFFFF;font-family:'AstralinkLatin','AstralinkDevanagari','Libre Baskerville','Source Serif 4',Georgia,serif;font-size:10pt;line-height:1.6;}
.draft-watermark{position:fixed;top:46%;left:50%;transform:translate(-50%,-50%) rotate(-32deg);font-size:36pt;font-weight:700;letter-spacing:0.12em;color:rgba(206,108,47,0.085);white-space:nowrap;pointer-events:none;z-index:0;}
.page-content{position:relative;z-index:1;}
.top-rule{border-top:2.8pt solid #0A2A66;margin-bottom:12pt;}
.top-rule::after{content:'';display:block;width:96pt;border-top:1.5pt solid #CE6C2F;margin-top:2pt;}
.letterhead{display:flex;justify-content:space-between;align-items:flex-start;gap:16pt;padding-bottom:11pt;border-bottom:0.75pt solid #DBE0E8;margin-bottom:14pt;}
.brand-logo{height:30pt;width:auto;display:block;}
.brand-wordmark{font-size:15pt;font-weight:700;letter-spacing:0.08em;color:#0A2A66;}
.brand-sub{font-size:7.5pt;letter-spacing:0.12em;text-transform:uppercase;color:#CE6C2F;margin-top:2pt;}
.publisher-meta{max-width:58%;text-align:right;font-size:8pt;color:#556277;line-height:1.48;overflow-wrap:anywhere;}
.publisher-meta strong{display:block;font-size:9.2pt;color:#0A2A66;margin-bottom:1pt;}
.title-banner{display:flex;justify-content:space-between;align-items:center;gap:12pt;padding:10pt 12pt;border:0.75pt solid #DBE0E8;border-left:3pt solid #0A2A66;border-radius:4pt;background:#F8FAFC;margin-bottom:12pt;}
h1{font-size:16pt;color:#0A2A66;margin:0;font-weight:700;letter-spacing:-0.01em;}
.title-sub{font-size:8.2pt;color:#556277;margin-top:2pt;}
.status-badge{font-size:7.4pt;font-weight:700;letter-spacing:0.06em;padding:3.5pt 9pt;border-radius:3pt;border:0.75pt solid currentColor;white-space:nowrap;}
.badge-executed{color:#0F6E44;background:#ECF9F2;border-color:#9ED8B8;}
.badge-signed{color:#0A2A66;background:#EEF3FB;border-color:#B7CBEB;}
.badge-draft{color:#AD5528;background:#FDF4EC;border-color:#EBC3A6;}
.parties-grid{display:grid;grid-template-columns:1fr 1fr;gap:10pt;margin-bottom:14pt;break-inside:avoid;}
.party-card{border:0.65pt solid #DBE0E8;border-radius:4pt;padding:8.5pt 10pt;background:#FFFFFF;min-width:0;overflow-wrap:anywhere;}
.party-label{font-size:7.2pt;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#CE6C2F;margin-bottom:4pt;}
.party-name{font-size:10pt;font-weight:700;color:#0A2A66;margin-bottom:2pt;}
.party-line{font-size:8.3pt;color:#475569;line-height:1.45;}
h2{break-after:avoid;font-size:11pt;color:#0A2A66;margin:16pt 0 8pt;padding-bottom:3.5pt;border-bottom:1pt solid #DBE0E8;}
h2::before{content:'';display:inline-block;width:3pt;height:10pt;background:#CE6C2F;vertical-align:-1pt;margin-right:6pt;border-radius:1pt;}
.schedule{width:100%;border-collapse:collapse;margin-bottom:10pt;font-size:8.9pt;border:0.6pt solid #E2E8F0;}
.schedule th,.schedule td{padding:5.5pt 8pt;text-align:left;vertical-align:top;border-bottom:0.5pt solid #E5E9F0;white-space:pre-wrap;overflow-wrap:anywhere;}
.schedule th{width:30%;color:#475569;font-weight:600;background:#F8FAFC;}
.schedule td{color:#1C2434;}
.schedule tr{break-inside:avoid;}
.scope-grid{display:grid;grid-template-columns:1fr 1fr;gap:10pt;margin:8pt 0 12pt;break-inside:avoid;}
.scope-card{border:0.6pt solid #E2E8F0;border-radius:4pt;padding:8pt 10pt;background:#FAFBFD;}
.scope-title{font-size:8pt;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;color:#0A2A66;margin:0 0 5pt;}
.scope-list{margin:0;padding-left:13pt;font-size:8.6pt;color:#1C2434;line-height:1.5;}
.scope-list li{margin-bottom:2.5pt;}
article{overflow-wrap:anywhere;line-height:1.6;font-size:10pt;}
article h2{break-before:page;}
article h3{color:#0A2A66;break-after:avoid;margin:12pt 0 3.5pt;font-size:10.4pt;}
article p{white-space:pre-wrap;orphans:3;widows:3;margin:0 0 5.5pt;}
.sig-grid{display:grid;grid-template-columns:1fr 1fr;gap:12pt;margin-top:10pt;break-inside:avoid;}
.sig-card{min-width:0;overflow-wrap:anywhere;border:0.75pt solid #CBD5E1;border-radius:4pt;padding:10pt 12pt;background:#FFFFFF;min-height:108pt;}
.sig-card-pending{background:#FAFBFD;border-style:dashed;}
.sig-role{font-size:7.4pt;font-weight:700;letter-spacing:0.06em;color:#0A2A66;text-transform:uppercase;margin-bottom:6pt;}
.sig-img{display:block;max-width:210px;height:auto;margin:4pt 0 6pt;border:0.5pt solid #E5E9F0;padding:2pt;}
.sig-script{font-style:italic;font-size:15pt;color:#0A2A66;padding:6pt 0 4pt;border-bottom:0.6pt solid #DBE0E8;margin-bottom:6pt;}
.sig-line{height:34pt;border-bottom:0.6pt dashed #CBD5E1;margin-bottom:6pt;}
.sig-name{font-size:10pt;font-weight:700;color:#1C2434;}
.sig-meta{font-size:8pt;color:#556277;margin-top:2pt;overflow-wrap:anywhere;}
.sig-pending{font-size:8.6pt;font-style:italic;color:#64748B;margin:4pt 0 0;}
.attestation{margin-top:12pt;padding:8.5pt 10pt;border:0.6pt solid #DBE0E8;background:#F8FAFC;border-radius:4pt;font-size:7.8pt;color:#556277;line-height:1.52;break-inside:avoid;}
</style>
</head>
<body>
${watermarkHtml}
<div class="page-content">
  <div class="top-rule"></div>
  <header class="letterhead">
    <div>
      ${logoUri
        ? `<img class="brand-logo" src="${logoUri}" alt="Astralink Publishing"/>`
        : `<div class="brand-wordmark">ASTRALINK PUBLISHING</div><div class="brand-sub">Book Publishing &amp; Distribution</div>`}
    </div>
    <div class="publisher-meta">
      <strong>${escapeHtml(publisherName)}</strong>
      ${meta.registeredAddress?`<div>${escapeHtml(meta.registeredAddress)}</div>`:''}
      ${meta.gstin?`<div>GSTIN: ${escapeHtml(meta.gstin)}</div>`:''}
      ${contactLine?`<div>${escapeHtml(contactLine)}</div>`:''}
    </div>
  </header>

  <div class="title-banner">
    <div>
      <h1>Book Publishing Agreement</h1>
      <div class="title-sub">Reference: ${escapeHtml(executionRef)} · Revision ${escapeHtml(payload.approvedRevision)}${meta.jurisdiction?` · Jurisdiction: ${escapeHtml(meta.jurisdiction)}`:''}</div>
    </div>
    <span class="status-badge ${statusClass}">${escapeHtml(statusLabel)}</span>
  </div>

  <section class="parties-grid" aria-label="Agreement parties">
    <div class="party-card">
      <div class="party-label">Publisher</div>
      <div class="party-name">${escapeHtml(publisherName)}</div>
      ${meta.registeredAddress?`<div class="party-line">${escapeHtml(meta.registeredAddress)}</div>`:''}
      ${meta.gstin?`<div class="party-line">GSTIN: ${escapeHtml(meta.gstin)}</div>`:''}
      ${contactLine?`<div class="party-line">${escapeHtml(contactLine)}</div>`:''}
    </div>
    <div class="party-card">
      <div class="party-label">Author</div>
      <div class="party-name">${escapeHtml(payload.authorName||'')}</div>
      ${payload.penName?`<div class="party-line">Pen Name: ${escapeHtml(payload.penName)}</div>`:''}
      ${payload.authorEmail?`<div class="party-line">${escapeHtml(payload.authorEmail)}</div>`:''}
      ${payload.billingAddress?`<div class="party-line">${escapeHtml(payload.billingAddress)}</div>`:''}
    </div>
  </section>

  <h2>1. Book Details &amp; Selected Publishing Plan</h2>
  ${table([...compactRows,['Revision',payload.approvedRevision],['Reference',executionRef]])}

  ${(servicesList.length||deliverablesList.length)?`<div class="scope-grid">
    ${servicesList.length?`<div class="scope-card"><h4 class="scope-title">Included services</h4><ul class="scope-list">${servicesList.map(s=>'<li>'+escapeHtml(s)+'</li>').join('')}</ul></div>`:''}
    ${deliverablesList.length?`<div class="scope-card"><h4 class="scope-title">Deliverables</h4><ul class="scope-list">${deliverablesList.map(d=>'<li>'+escapeHtml(d)+'</li>').join('')}</ul></div>`:''}
  </div>`:''}

  <h2>2. Publishing Rights &amp; Standard Terms</h2>
  <article>${documentBody}</article>

  ${changes.length?'<h2>3. Promotional Discount &amp; Agreed Variations</h2>'+table(changes):''}

  <h2>${changes.length?'4':'3'}. Execution &amp; Electronic Acceptance</h2>
  <div class="sig-grid">
    ${renderSignatureCard(`For ${publisherName} (Publisher)`,publisherSignature,isExecuted)}
    ${renderSignatureCard('For the Author',authorSignature,isExecuted)}
  </div>

  <div class="attestation">
    ${publisherSignature?.consentText?`<div>${escapeHtml(publisherSignature.consentText)}</div>`:''}
    ${authorSignature?.consentText?`<div>${escapeHtml(authorSignature.consentText)}</div>`:''}
    <strong>Electronic Acceptance Attestation:</strong> This document records authenticated first-party electronic acceptance under Section 10A of the Information Technology Act, 2000 (India). It is not a certified digital signature or Aadhaar eSign.
  </div>
</div>
</body>
</html>`;
}

export function createUnicodeAgreementPdfRenderer({latinFontPath,devanagariFontPath,chromiumLauncher,chromiumSandbox=false,timeoutMs=15_000}={}){
  const latinFontUri=loadFontDataUri(latinFontPath,'Latin');
  const devanagariFontUri=loadFontDataUri(devanagariFontPath,'Devanagari');
  const run = promisify(execFile);
  let coveragePromise;
  async function coverage(path) {
    const {stdout} = await run('fc-query', ['--format=%{charset}', path], {timeout:5000,maxBuffer:100000});
    const ranges = stdout.trim().split(/\s+/).map(value => {
      const [a,b=a] = value.split('-');
      return [parseInt(a,16),parseInt(b,16)];
    }).filter(([a,b])=>Number.isInteger(a)&&Number.isInteger(b)&&a<=b);
    if (!ranges.length) throw new Error('Font coverage unavailable');
    return ranges;
  }
  return async function renderUnicodeAgreementPdf(input){
    coveragePromise ??= Promise.all([coverage(latinFontPath),coverage(devanagariFontPath)]).catch(() => {
      coveragePromise = undefined;
      throw new BackendHttpError(503,'UNICODE_PDF_UNAVAILABLE','Approved font coverage could not be verified.');
    });
    const ranges = (await coveragePromise).flat();
    for (const ch of electronicAcceptanceText(input)) {
      const cp=ch.codePointAt(0);
      if ([9,10,13,0x200c,0x200d].includes(cp)) continue;
      if (!ranges.some(([a,b])=>cp>=a&&cp<=b)) {
        throw new BackendHttpError(409,'PDF_SCRIPT_UNSUPPORTED','Approved fonts do not cover every character in this agreement. No PDF was archived.');
      }
    }
    const html=buildUnicodeAgreementHtml(input,{latinFontUri,devanagariFontUri});
    const browser=await launchAgreementChromium(chromiumSandbox,chromiumLauncher);
    try{
      const context=await browser.newContext({javaScriptEnabled:false,offline:true});
      try{
        const page=await context.newPage();
        page.setDefaultTimeout(timeoutMs);
        await page.route('**/*',route=>route.abort('blockedbyclient'));
        await page.setContent(html,{waitUntil:'load',timeout:timeoutMs});
        const footerStatus=Boolean(input.authorSignature&&input.publisherSignature)?'EXECUTED':'DRAFT';
        const raw=await page.pdf({
          format:'A4',
          printBackground:true,
          displayHeaderFooter:true,
          headerTemplate:'<div></div>',
          footerTemplate:`<div style="width:100%;font-family:Georgia,serif;font-size:8px;color:#556277;padding:0 18mm;display:flex;justify-content:space-between;align-items:center;"><span>Confidential · ASTRALINK PUBLISHING · ${escapeHtml(input.executionRef)} · ${footerStatus}</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>`,
          margin:{top:'14mm',right:'14mm',bottom:'20mm',left:'14mm'},
        });
        return validatePdfBytes(Buffer.from(raw));
      }finally{await context.close();}
    }finally{await browser.close();}
  };
}
