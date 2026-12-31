import {createHash} from 'node:crypto';
import {BackendHttpError} from '../foundation/auth.mjs';
import {canonicalizeJson} from '../foundation/canonicalVerification.mjs';

export const AUTHOR_CONSENT = 'I have read the approved legal document and commercial schedule. I intend to sign this exact agreement electronically using my authenticated account and typed name.';
export const PUBLISHER_FIRST_CONSENT = 'I am authorized to sign for Astralink Publishing. I approve and sign this exact agreement electronically using my authenticated account and typed name, for the author to review and accept.';
export const PUBLISHER_CONSENT = 'I am authorized to sign for Astralink Publishing. I accept and countersign this exact approved agreement electronically using my authenticated account and typed name.';
export const digestBytes=bytes=>createHash('sha256').update(bytes).digest('hex');
export const evidenceDigest=value=>'sha256:'+digestBytes(Buffer.from(canonicalizeJson(value),'utf8'));
export function typedSignatureName(input) {
  const value=typeof input==='string'?input.trim().normalize('NFC'):'';
  if(value.length<2||value.length>120||/[\u0000-\u001f\u007f]/u.test(value))
    throw new BackendHttpError(400,'INVALID_SIGNATURE_NAME','Enter your full legal name (2–120 characters).');
  return value;
}
export function normalizedName(value){return String(value??'').normalize('NFC').trim().replace(/\s+/gu,' ').toLowerCase();}
export const SIGNATURE_WIDTH=320, SIGNATURE_HEIGHT=96;
export function validateSignatureAppearance(input){
  if(input===undefined||input===null)return null;
  const invalid=()=>new BackendHttpError(400,'INVALID_SIGNATURE_APPEARANCE','Signature must be a non-blank normalized 320 × 96 monochrome mark.');
  if(!input||input.format!=='mono_bitmap_v1'||typeof input.data!=='string'||input.data.length!==5120||
     !/^[A-Za-z0-9+/]+$/.test(input.data))throw invalid();
  const bytes=Buffer.from(input.data,'base64');
  if(bytes.length!==3840||bytes.toString('base64')!==input.data)throw invalid();
  let ink=0;
  for(let byte of bytes)while(byte){ink++;byte&=byte-1;}
  if(ink<16||ink>16000)throw invalid();
  return {format:'mono_bitmap_v1',data:input.data,width:SIGNATURE_WIDTH,height:SIGNATURE_HEIGHT,sha256:digestBytes(bytes)};
}
export function signatureEvidenceForDisplay(evidence){
  const {appearance,...rest}=evidence;
  return appearance?{...rest,appearance:{format:appearance.format,width:appearance.width,height:appearance.height,sha256:appearance.sha256}}:rest;
}
export function sameSignatureAppearance(previous,appearance){
  return (previous?.appearance?.sha256??null)===(appearance?.sha256??null);
}
export function consentEvidence(actor,name,at,doc,kind,appearance=null){
  return {method:'typed_name_authenticated_consent',role:kind,typedName:name,
    uid:actor.uid,verifiedEmail:actor.email,signedAt:at,
    approvedRevision:doc.approvedRevision,approvedCanonicalSha256:doc.approvedCanonicalSha256,
    consentText:kind==='author'?AUTHOR_CONSENT:PUBLISHER_CONSENT,consentVersion:'1.0.0',
    ...(appearance?{appearance}:{})};
}

// Dependency-free, deterministic PDF renderer for Latin-script deployments.
// Rejects unsupported glyphs instead of silently dropping or transliterating contract text.
// A separately reviewed Unicode renderer can be injected by deployment configuration.
const winAnsi=new Map([...['€','‚','ƒ','„','…','†','‡','ˆ','‰','Š','‹','Œ','Ž','‘','’','“','”','•','–','—','˜','™','š','›','œ','ž','Ÿ']].map((ch,i)=>[ch,[128,130,131,132,133,134,135,136,137,138,139,140,142,145,146,147,148,149,150,151,152,153,154,155,156,158,159][i]]));
function encodeText(value){
  let out='';
  for(const ch of value){
    const n=ch.codePointAt(0);
    if(n>=32&&n<=126||n>=160&&n<=255)out+=String.fromCharCode(n);
    else if(winAnsi.has(ch))out+=String.fromCharCode(winAnsi.get(ch));
    else throw new BackendHttpError(409,'PDF_SCRIPT_UNSUPPORTED','This document needs a Unicode-capable approved PDF renderer. No signature has been executed.');
  }
  return out;
}
const escapePdf=s=>s.replace(/([\\()])/g,'\\$1');
const pdfText=s=>escapePdf(encodeText(String(s??'').replace(/\t/g,'    ').replace(/\r\n?/g,' ')));

function parseHeaderMetadata(legalText){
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
      if(foundAny){consumed++;continue;}
      break;
    }
    const m=raw.match(/^(Publisher|Registered address|GSTIN|Email|Phone|Website|Contact|Jurisdiction):\s*(.+)$/);
    if(!m)break;
    meta[keyMap[m[1]]]=m[2].trim();
    foundAny=true;
    consumed++;
  }
  return {meta,bodyText:(foundAny?lines.slice(consumed):lines).join('\n').trim()};
}

function wrapText(text, maxChars){
  const clean=String(text??'').replace(/\t/g,'    ').replace(/\r\n?/g,'\n');
  const out=[];
  for(const para of clean.split('\n')){
    if(!para.trim()){out.push('');continue;}
    const words=para.split(/\s+/).filter(Boolean);
    let line='';
    for(const word of words){
      if(word.length>maxChars){
        if(line){out.push(line);line='';}
        for(let i=0;i<word.length;i+=maxChars)out.push(word.slice(i,i+maxChars));
        continue;
      }
      if(!line)line=word;
      else if(line.length+1+word.length<=maxChars)line+=' '+word;
      else {out.push(line);line=word;}
    }
    if(line)out.push(line);
  }
  return out.length?out:[''];
}

// Use the signed snapshot only. Keep storage identities and audit data in the archive.
export function commercialSchedule(payload){
  const plan=payload.selectedPlanSnapshot??{};
  const t=payload.negotiatedTerms??payload.agreementTerms??{};
  const payment=t.flexiblePaymentSchedule;
  const money=n=>Number.isSafeInteger(n)?'INR '+(n/100).toFixed(2):'Not specified';
  const rows=[
    ['Work',payload.bookTitle],['Author',payload.authorName],['Email',payload.authorEmail],
    ['Requirements',payload.customRequirements],['Plan',plan.planName],['List price',money(plan.basePricePaise)],
    ['Included services',plan.includedServices?.join('; ')],
    ['Deliverables',plan.deliverables?.join('; ')],
    ['Author copies',plan.includedAuthorCopies],['Royalty',plan.royaltyTerms],
    ['Publication timeline',plan.publishingTimeline],
    ['Agreed total',money(t.agreedAmountPaise??t.agreedTotalPaise??payload.agreedTotalPaise)],
    ['Payment schedule',payment?.summary],
    ...(payment?.installments??[]).map(i=>[i.label,[money(i.amountPaise),i.dueDate,i.trigger].filter(Boolean).join(' · ')]),
  ].filter(([,v])=>v!==undefined&&v!==null&&v!=='');
  const changes=[];
  if(t.negotiatedDiscountPaise)changes.push(['Discount',money(t.negotiatedDiscountPaise)]);
  for(const item of t.additionalServices??[])changes.push(['Additional service',item.name+' · '+money(item.pricePaise)]);
  for(const [label,key] of [['Author copies','includedAuthorCopies'],['Royalty','royaltyTerms'],['Publication timeline','publishingTimeline']]){
    if(t[key]!=null && t[key]!==plan[key])changes.push([label,t[key]]);
  }
  if(t.customizedDeliverables?.length && JSON.stringify(t.customizedDeliverables)!==JSON.stringify(plan.deliverables))
    changes.push(['Revised deliverables',t.customizedDeliverables.join('; ')]);
  if(t.specialConditions)changes.push(['Special conditions',t.specialConditions]);
  for(const c of payload.acceptedRequestedChanges??[])changes.push(['Approved change',[c.summary,c.decisionNote].filter(Boolean).join(' · ')]);
  return {rows,changes};
}

export function electronicAcceptanceText({payload,authorSignature,publisherSignature,executionRef}){
  const {rows,changes}=commercialSchedule(payload);
  const lines=items=>items.map(([k,v])=>k+': '+v);
  return [
    'ASTRALINK PUBLISHING  /  PUBLISHING AGREEMENT',
    'Reference: '+executionRef+'  ·  Revision '+payload.approvedRevision,
    '', '1. Book Details & Selected Publishing Plan', ...lines(rows),
    '', '2. Publishing Rights & Standard Terms', payload.legalDocument.text,
    ...(changes.length?['','3. Promotional Discount & Agreed Variations',...lines(changes)]:[]),
    '', (changes.length?'4':'3')+'. Execution & Electronic Acceptance',
    ...[publisherSignature,authorSignature].filter(Boolean).flatMap(sig=>[
      [sig.typedName,sig.verifiedEmail,sig.signedAt].filter(Boolean).join(' · '),sig.consentText]),
    'Not a certified digital signature or Aadhaar eSign.',
  ].join('\n').replace(/\r\n?/g,'\n');
}

export function renderElectronicAcceptancePdf(input){
  const {payload,authorSignature,publisherSignature,executionRef}=input;
  // Fail closed up-front if any character in the canonical agreement text is outside WinAnsi.
  for(const line of electronicAcceptanceText(input).split('\n')){
    encodeText(line.replace(/\t/g,'    '));
  }

  const isExecuted=Boolean(authorSignature&&publisherSignature);
  const statusLabel=isExecuted
    ?'FULLY EXECUTED AGREEMENT'
    :publisherSignature
      ?'PUBLISHER SIGNED - AWAITING AUTHOR'
      :'DRAFT - FOR REVIEW ONLY';

  const {rows,changes}=commercialSchedule(payload);
  const plan=payload.selectedPlanSnapshot??{};
  const negotiated=payload.negotiatedTerms??payload.agreementTerms??{};
  const servicesList=Array.isArray(plan.includedServices)?plan.includedServices.filter(Boolean):[];
  const deliverablesList=Array.isArray(negotiated.customizedDeliverables)&&negotiated.customizedDeliverables.length
    ?negotiated.customizedDeliverables.filter(Boolean)
    :(Array.isArray(plan.deliverables)?plan.deliverables.filter(Boolean):[]);
  const compactRows=rows.filter(([k])=>k!=='Included services'&&k!=='Deliverables');

  const legal=payload.legalDocument?.text??'';
  const {meta,bodyText}=parseHeaderMetadata(legal);
  const publisherName=meta.publisherName||'Astralink Publishing';
  const contactLine=[meta.email,meta.phone,meta.website].filter(Boolean).join(' · ')||meta.contact;

  // Color palette (RGB 0..1)
  const C={
    navy:'0.039 0.165 0.400',
    copper:'0.808 0.424 0.184',
    ink:'0.110 0.141 0.204',
    muted:'0.333 0.384 0.467',
    rule:'0.859 0.878 0.910',
    tint:'0.973 0.980 0.988',
    success:'0.059 0.431 0.267',
    successBg:'0.925 0.976 0.949',
    draftBg:'0.992 0.957 0.925',
    signedBg:'0.933 0.953 0.984',
    white:'1 1 1',
    watermark:'0.955 0.930 0.910',
  };

  const PAGE_W=595, PAGE_H=842, M=46, CW=PAGE_W-M*2, BOTTOM_Y=64;
  const pageStreams=[];
  let cur='';
  let y=PAGE_H-M;

  const rect=(x,bottomY,w,h,fillRgb,strokeRgb,lw=0.6)=>{
    let s='q ';
    if(fillRgb)s+=`${fillRgb} rg `;
    if(strokeRgb)s+=`${strokeRgb} RG ${lw} w `;
    s+=`${x.toFixed(1)} ${bottomY.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)} re `;
    s+=fillRgb&&strokeRgb?'B':fillRgb?'f':'S';
    return s+' Q\n';
  };
  const hline=(x1,yPos,x2,rgb,lw=0.6)=>`q ${rgb} RG ${lw} w ${x1.toFixed(1)} ${yPos.toFixed(1)} m ${x2.toFixed(1)} ${yPos.toFixed(1)} l S Q\n`;
  const txt=(font,size,x,yPos,text,rgb=C.ink)=>`BT /${font} ${size} Tf ${rgb} rg ${x.toFixed(1)} ${yPos.toFixed(1)} Td (${pdfText(text)}) Tj ET\n`;
  const txtRight=(font,size,rightX,yPos,text,rgb=C.ink)=>{
    const approxW=String(text??'').length*size*0.47;
    return txt(font,size,Math.max(M,rightX-approxW),yPos,text,rgb);
  };

  // Vector Astralink star + open book emblem for crisp branded letterhead without external assets
  const drawVectorEmblem=(ox,oy)=>{
    const cx=ox+13, cy=oy+15;
    let s='q ';
    // Outer navy crest circle
    s+=`${C.navy} rg ${ox.toFixed(1)} ${(oy+2).toFixed(1)} 26 26 re f `;
    // Copper inner star diamond
    s+=`${C.copper} rg ${cx.toFixed(1)} ${(cy+9).toFixed(1)} m ${(cx+3).toFixed(1)} ${(cy+3).toFixed(1)} l ${(cx+9).toFixed(1)} ${cy.toFixed(1)} l ${(cx+3).toFixed(1)} ${(cy-3).toFixed(1)} l ${cx.toFixed(1)} ${(cy-9).toFixed(1)} l ${(cx-3).toFixed(1)} ${(cy-3).toFixed(1)} l ${(cx-9).toFixed(1)} ${cy.toFixed(1)} l ${(cx-3).toFixed(1)} ${(cy+3).toFixed(1)} l h f `;
    // White inner sparkle
    s+=`${C.white} rg ${cx.toFixed(1)} ${(cy+3.5).toFixed(1)} m ${(cx+3.5).toFixed(1)} ${cy.toFixed(1)} l ${cx.toFixed(1)} ${(cy-3.5).toFixed(1)} l ${(cx-3.5).toFixed(1)} ${cy.toFixed(1)} l h f `;
    s+='Q\n';
    return s;
  };

  const drawWatermark=()=>{
    if(isExecuted)return '';
    const mark=publisherSignature?'AWAITING AUTHOR':'DRAFT';
    // 32-degree rotated subtle diagonal watermark
    const cos='0.848', sin='0.530', nsin='-0.530';
    return `q BT /F4 44 Tf ${C.watermark} rg ${cos} ${sin} ${nsin} ${cos} 175 355 Tm (${pdfText(mark)}) Tj ET Q\n`;
  };

  const startPage=(firstPage)=>{
    if(cur)pageStreams.push(cur);
    cur='';
    // Subtle watermark behind page content on drafts
    cur+=drawWatermark();
    // Top Navy + Copper double bar
    cur+=rect(M,PAGE_H-28,CW,2.6,C.navy,null);
    cur+=rect(M,PAGE_H-32.5,112,1.4,C.copper,null);

    if(firstPage){
      let topY=PAGE_H-68;
      // Left: Vector emblem + wordmark
      cur+=drawVectorEmblem(M,topY-4);
      cur+=txt('F2',14.5,M+34,topY+11,publisherName.toUpperCase(),C.navy);
      cur+=txt('F4',7.2,M+34,topY,'BOOK PUBLISHING & DISTRIBUTION',C.copper);

      // Right: Publisher identity block
      const rightLines=[
        ...(meta.registeredAddress?wrapText(meta.registeredAddress,44).slice(0,2):[]),
        ...(meta.gstin?['GSTIN: '+meta.gstin]:[]),
        ...(contactLine?wrapText(contactLine,48).slice(0,2):[]),
      ];
      let ry=topY+14;
      cur+=txtRight('F2',8.8,PAGE_W-M,ry,publisherName,C.navy);
      ry-=11;
      for(const line of rightLines){
        cur+=txtRight('F1',7.8,PAGE_W-M,ry,line,C.muted);
        ry-=10;
      }

      const sepY=Math.min(topY-12,ry-2);
      cur+=hline(M,sepY,PAGE_W-M,C.rule,0.7);

      // Title banner box with Navy left bar + Status pill
      const bannerH=42;
      const bannerBottom=sepY-10-bannerH;
      cur+=rect(M,bannerBottom,CW,bannerH,C.tint,C.rule,0.6);
      cur+=rect(M,bannerBottom,3.5,bannerH,C.navy,null);
      cur+=txt('F2',15,M+12,bannerBottom+24,'Book Publishing Agreement',C.navy);
      const subMeta=`Reference: ${executionRef} · Revision ${payload.approvedRevision}${meta.jurisdiction?' · Jurisdiction: '+meta.jurisdiction:''}`;
      cur+=txt('F1',8,M+12,bannerBottom+10,subMeta,C.muted);

      const badgeBg=isExecuted?C.successBg:publisherSignature?C.signedBg:C.draftBg;
      const badgeFg=isExecuted?C.success:publisherSignature?C.navy:C.copper;
      const badgeW=Math.min(185,Math.max(118,statusLabel.length*4.9+18));
      const badgeX=PAGE_W-M-badgeW-10;
      cur+=rect(badgeX,bannerBottom+12,badgeW,18,badgeBg,badgeFg,0.7);
      cur+=txt('F4',7.2,badgeX+9,bannerBottom+18.5,statusLabel,badgeFg);

      y=bannerBottom-14;
    }else{
      cur+=txt('F3',8,M,PAGE_H-46,`${publisherName} - Book Publishing Agreement`,C.muted);
      cur+=txtRight('F4',7.2,PAGE_W-M,PAGE_H-46,statusLabel,isExecuted?C.success:C.copper);
      cur+=hline(M,PAGE_H-52,PAGE_W-M,C.rule,0.5);
      y=PAGE_H-68;
    }
  };

  const ensureSpace=(needed)=>{
    if(y-needed<BOTTOM_Y)startPage(false);
  };

  const sectionHeading=(title)=>{
    ensureSpace(34);
    y-=6;
    cur+=rect(M,y-2,3,11,C.copper,null);
    cur+=txt('F2',11,M+9,y,title,C.navy);
    y-=6;
    cur+=hline(M,y,PAGE_W-M,C.rule,0.6);
    y-=14;
  };

  const drawKeyValueTable=(items)=>{
    const labelW=148;
    const valMaxChars=64;
    items.forEach(([label,val],idx)=>{
      const lines=wrapText(String(val??''),valMaxChars);
      const rowH=Math.max(18,lines.length*11.5+7);
      ensureSpace(rowH+2);
      const rowBottom=y-rowH+4;
      if(idx%2===0)cur+=rect(M,rowBottom,CW,rowH,C.tint,null);
      cur+=hline(M,rowBottom,PAGE_W-M,C.rule,0.35);
      cur+=txt('F2',8.6,M+6,y-8,label,C.muted);
      let ly=y-8;
      for(const line of lines){
        cur+=txt('F1',8.8,M+labelW,ly,line,C.ink);
        ly-=11.5;
      }
      y-=rowH;
    });
    y-=8;
  };

  // Start Page 1
  startPage(true);

  // Side-by-side Parties Block
  const gap=12;
  const colW=(CW-gap)/2;
  const pubPartyLines=[
    ...(meta.registeredAddress?wrapText(meta.registeredAddress,40):[]),
    ...(meta.gstin?['GSTIN: '+meta.gstin]:[]),
    ...(contactLine?wrapText(contactLine,42):[]),
  ];
  const authPartyLines=[
    ...(payload.penName?['Pen Name: '+payload.penName]:[]),
    ...(payload.authorEmail?[payload.authorEmail]:[]),
    ...(payload.billingAddress?wrapText(payload.billingAddress,40):[]),
  ];
  const partyH=Math.max(58,34+Math.max(pubPartyLines.length,authPartyLines.length,2)*11);
  ensureSpace(partyH+10);
  const partyBottom=y-partyH;
  // Publisher card
  cur+=rect(M,partyBottom,colW,partyH,C.white,C.rule,0.6);
  cur+=txt('F4',7,M+8,y-13,'PUBLISHER',C.copper);
  cur+=txt('F2',9.8,M+8,y-25,publisherName,C.navy);
  let py=y-37;
  for(const line of pubPartyLines){cur+=txt('F1',8.2,M+8,py,line,C.muted);py-=11;}
  // Author card
  const rightCardX=M+colW+gap;
  cur+=rect(rightCardX,partyBottom,colW,partyH,C.white,C.rule,0.6);
  cur+=txt('F4',7,rightCardX+8,y-13,'AUTHOR',C.copper);
  cur+=txt('F2',9.8,rightCardX+8,y-25,payload.authorName||'Author',C.navy);
  let ay=y-37;
  for(const line of authPartyLines){cur+=txt('F1',8.2,rightCardX+8,ay,line,C.muted);ay-=11;}
  y=partyBottom-12;

  // Section 1 · Commercial Schedule
  sectionHeading('1. Book Details & Selected Publishing Plan');
  drawKeyValueTable([...compactRows,['Revision',payload.approvedRevision],['Reference',executionRef]]);

  if(servicesList.length>0){
    ensureSpace(26);
    cur+=txt('F2',9.2,M,y,'Included Services',C.navy);
    y-=13;
    for(const svc of servicesList){
      const lines=wrapText('-  '+svc,84);
      ensureSpace(lines.length*11.5+4);
      for(const line of lines){cur+=txt('F1',8.8,M+8,y,line,C.ink);y-=11.5;}
      y-=1.5;
    }
    y-=6;
  }
  if(deliverablesList.length>0){
    ensureSpace(26);
    cur+=txt('F2',9.2,M,y,'Deliverables',C.navy);
    y-=13;
    for(const item of deliverablesList){
      const lines=wrapText('-  '+item,84);
      ensureSpace(lines.length*11.5+4);
      for(const line of lines){cur+=txt('F1',8.8,M+8,y,line,C.ink);y-=11.5;}
      y-=1.5;
    }
    y-=6;
  }

  // Section 2 · Legal Terms
  sectionHeading('2. Publishing Rights & Standard Terms');
  for(const rawLine of bodyText.split('\n')){
    const trimmed=rawLine.trim();
    if(!trimmed){y-=5;continue;}
    if(/^(?:Annexure B\b|2\.\s*(?:Annexure|Publishing Rights))/i.test(trimmed))continue;
    const isSubheading=/^\d{1,2}\.\s/.test(trimmed)&&trimmed.length<=160;
    const wrapped=wrapText(trimmed,isSubheading?74:86);
    ensureSpace(wrapped.length*12+(isSubheading?14:6));
    if(isSubheading){
      y-=4;
      for(const line of wrapped){cur+=txt('F2',9.8,M,y,line,C.navy);y-=12.5;}
      y-=2;
    }else{
      for(const line of wrapped){cur+=txt('F1',9.2,M,y,line,C.ink);y-=12;}
      y-=3;
    }
  }

  // Optional Section 3 · Promotional Discount & Agreed Variations
  if(changes.length>0){
    sectionHeading('3. Promotional Discount & Agreed Variations');
    drawKeyValueTable(changes);
  }

  // Execution & Electronic Acceptance Signature Cards
  sectionHeading((changes.length>0?'4':'3')+'. Execution & Electronic Acceptance');
  const sigCardH=124;
  ensureSpace(sigCardH+66);
  const sigBottom=y-sigCardH;

  const drawSigBox=(x,roleLabel,sig)=>{
    cur+=rect(x,sigBottom,colW,sigCardH,sig?C.white:C.tint,C.rule,0.7);
    cur+=txt('F4',7.2,x+10,y-14,roleLabel,C.navy);
    if(!sig){
      cur+=hline(x+10,sigBottom+46,x+colW-10,C.rule,0.5);
      cur+=txt('F3',8.6,x+10,sigBottom+30,'Pending electronic signature',C.muted);
      return;
    }
    let textTopY=y-30;
    if(sig.appearance){
      const validated=validateSignatureAppearance(sig.appearance);
      if(validated.sha256!==sig.appearance.sha256){
        throw new BackendHttpError(409,'SIGNATURE_APPEARANCE_TAMPERED','Signature appearance integrity check failed.');
      }
      const hex=Buffer.from(validated.data,'base64').toString('hex');
      const imgW=144, imgH=43;
      const imgY=y-68;
      cur+=rect(x+10,imgY-2,imgW+4,imgH+4,C.white,C.rule,0.4);
      cur+=`q ${imgW} 0 0 ${imgH} ${(x+12).toFixed(1)} ${imgY.toFixed(1)} cm BI /W 320 /H 96 /BPC 1 /CS /G /D [1 0] /F /AHx ID\n${hex}>\nEI Q\n`;
      textTopY=imgY-14;
    }else{
      cur+=txt('F3',13,x+10,y-42,sig.typedName,C.navy);
      cur+=hline(x+10,y-48,x+colW-10,C.rule,0.5);
      textTopY=y-62;
    }
    cur+=txt('F2',9.6,x+10,textTopY,sig.typedName,C.ink);
    if(sig.verifiedEmail)cur+=txt('F1',7.8,x+10,textTopY-12,sig.verifiedEmail,C.muted);
    if(sig.signedAt)cur+=txt('F1',7.6,x+10,textTopY-23,'Signed: '+sig.signedAt,C.muted);
  };

  drawSigBox(M,`FOR ${publisherName.toUpperCase()} (PUBLISHER)`,publisherSignature);
  drawSigBox(rightCardX,'FOR THE AUTHOR',authorSignature);
  y=sigBottom-12;

  // Electronic Acceptance Attestation Box
  const attLines=[
    'ASTRALINK PUBLISHING - ELECTRONIC ACCEPTANCE RECORD',
    ...(publisherSignature?.consentText?wrapText('Publisher: '+publisherSignature.consentText,92):[]),
    ...(authorSignature?.consentText?wrapText('Author: '+authorSignature.consentText,92):[]),
    ...wrapText('Authenticated first-party electronic acceptance under Section 10A of the Information Technology Act, 2000 (India). Not a certified digital signature or Aadhaar eSign.',92),
  ];
  const attH=attLines.length*10+14;
  ensureSpace(attH+4);
  const attBottom=y-attH;
  cur+=rect(M,attBottom,CW,attH,C.tint,C.rule,0.5);
  let attY=y-12;
  attLines.forEach((line,idx)=>{
    cur+=txt(idx===0?'F4':'F1',idx===0?7.2:7.5,M+8,attY,line,idx===0?C.navy:C.muted);
    attY-=10;
  });

  // Push final page
  pageStreams.push(cur);

  // Add consistent running footer across every page
  const totalPages=pageStreams.length;
  const footerStatus=isExecuted?'EXECUTED':'DRAFT';
  const finalPages=pageStreams.map((stream,idx)=>{
    const footer=
      hline(M,46,PAGE_W-M,C.rule,0.5)+
      txt('F1',7.8,M,33,`Confidential · ${publisherName} · ${executionRef} · ${footerStatus}`,C.muted)+
      txtRight('F1',7.8,PAGE_W-M,33,`Page ${idx+1} of ${totalPages}`,C.muted);
    return stream+footer;
  });

  // Build PDF-1.4 object table with 4 standard Type1 fonts (/F1 Times, /F2 Times-Bold, /F3 Times-Italic, /F4 Helvetica-Bold)
  const objects=[
    '<< /Type /Catalog /Pages 2 0 R >>',
    '',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Times-Italic /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  ];
  const fontRes='<< /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R >>';
  const kids=[];
  for(const stream of finalPages){
    const pageNo=objects.length+1;
    const streamNo=pageNo+1;
    kids.push(pageNo+' 0 R');
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font ${fontRes} >> /Contents ${streamNo} 0 R >>`,
      `<< /Length ${Buffer.byteLength(stream,'latin1')} >>\nstream\n${stream}endstream`,
    );
  }
  objects[1]=`<< /Type /Pages /Count ${kids.length} /Kids [${kids.join(' ')}] >>`;

  let pdf='%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  const offsets=[0];
  for(const [i,obj] of objects.entries()){
    offsets.push(Buffer.byteLength(pdf,'latin1'));
    pdf+=(i+1)+' 0 obj\n'+obj+'\nendobj\n';
  }
  const xref=Buffer.byteLength(pdf,'latin1');
  pdf+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+
    offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+
    'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
  return Buffer.from(pdf,'latin1');
}

export function validatePdfBytes(bytes){
  if(!Buffer.isBuffer(bytes)||bytes.length<100||bytes.length>2_000_000||bytes.subarray(0,5).toString()!=='%PDF-')
    throw new BackendHttpError(503,'AGREEMENT_PDF_INVALID','The server PDF renderer did not produce a valid bounded PDF.');
  return bytes;
}
