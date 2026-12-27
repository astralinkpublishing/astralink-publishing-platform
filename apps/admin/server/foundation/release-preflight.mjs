import {project as sharedProject,sharedTarget,bucket} from './shared-sandbox.mjs';
import {createHash} from 'node:crypto';
import {readFile,stat} from 'node:fs/promises';
import {isAbsolute} from 'node:path';
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const text=(v,max=240)=>typeof v==='string'&&v.trim().length>0&&v===v.trim()&&v.length<=max;
const project=v=>text(v,30)&&/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(v)&&!v.startsWith('demo-');
const id=v=>text(v,128)&&/^[A-Za-z0-9_-]+$/.test(v);
const sha=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const https=v=>{
  if(!text(v,2048))return null;
  try{
    const u=new URL(v);
    if(u.protocol!=='https:'||u.username||u.password||u.port||u.search||u.hash||
       !u.hostname.includes('.')||u.hostname==='localhost'||
       /(^|\.)(localhost|local|invalid|test|example)$/.test(u.hostname)||
       /^(?:\d+\.){3}\d+$/.test(u.hostname))return null;
    return u;
  }catch{return null;}
};
const nonemptyArray=v=>Array.isArray(v)&&v.length>0&&v.length<=50&&v.every(s=>text(s,500));
const configKeys=['environment','stagingProjectId','productionProjectId','databaseId','privateBucket','apiUrl','adminUrl','authorPortalUrl','websiteUrl','planCatalogPath','planCatalogSha256','legalTemplatePath','legalTemplateSha256','latinFontPath','devanagariFontPath','firstPartySigningEnabled','emailMode','gatewayMode'];
// Local-only review: never initialize Firebase, access credentials, call external services or write data.
export function validateReleaseConfig(config){
  const issues=[];
  const add=(field,reason)=>issues.push({field,reason});
  if(!object(config))return [{field:'config',reason:'Provide a JSON object.'}];
  for(const key of Object.keys(config))if(!configKeys.includes(key))add('config','Unknown configuration key; keep credentials and unrelated settings outside this file.');
  if(config.environment!=='staging')add('environment','Only isolated staging is supported by this preflight.');
  if(!project(config.stagingProjectId))add('stagingProjectId','Explicit non-demo staging Firebase project ID required.');
  if(!project(config.productionProjectId))add('productionProjectId','Explicit production project ID required for isolation comparison only.');
  if(config.stagingProjectId===sharedProject || config.stagingProjectId===config.productionProjectId){
    if(!sharedTarget(config.stagingProjectId,config.productionProjectId,config.databaseId)||
       config.privateBucket!==bucket || config.gatewayMode!=='disabled'||config.emailMode!=='manual_draft')
      add('stagingProjectId','Shared staging requires reserved sandbox resources, disabled legacy gateway and manual email.');
  }
  if(config.databaseId!=='(default)'&&!id(config.databaseId))add('databaseId','Explicit staging Firestore database required.');
  if(!text(config.privateBucket,222)||!project(config.stagingProjectId)||
    !(config.privateBucket===config.stagingProjectId+'.appspot.com'||config.privateBucket===config.stagingProjectId+'.firebasestorage.app'||
      config.privateBucket.startsWith(config.stagingProjectId+'-')&&/^[a-z0-9][a-z0-9._-]+[a-z0-9]$/.test(config.privateBucket)))add('privateBucket','Explicit staging-specific private bucket required; not proof of bucket ownership.');
  const urls=['apiUrl','adminUrl','authorPortalUrl','websiteUrl'];
  for(const key of urls)if(!https(config[key]))add(key,'Explicit HTTPS staging endpoint required; no secrets, query or fragment.');
  for(const key of urls)if(https(config[key])?.pathname!=='/')add(key,'Use a staging origin root without a path.');
  const origins=urls.map(key=>https(config[key])?.origin);
  if(origins.every(Boolean)&&(new Set(origins).size!==urls.length||origins.some(v=>['https://astralink.in','https://www.astralink.in'].includes(v))))add('config','Use four distinct staging origins, never the live public website.');
  if(config.firstPartySigningEnabled!==false)add('firstPartySigningEnabled','Keep signing disabled until staging, legal and storage approval.');
  if(!['manual_draft','staging_resend'].includes(config.emailMode))add('emailMode','Choose manual draft or explicitly configured staging Resend delivery.');
  if(!['disabled','staging_zoho_sandbox'].includes(config.gatewayMode))add('gatewayMode','Choose disabled or isolated Zoho sandbox.');
  for(const key of ['planCatalogPath','legalTemplatePath','latinFontPath','devanagariFontPath'])
    if(!text(config[key],1024)||!isAbsolute(config[key]))add(key,'Use an explicit absolute path on the deployment host.');
  for(const key of ['planCatalogSha256','legalTemplateSha256'])
    if(!sha(config[key]))add(key,'Use SHA-256 of the publisher-approved file (64 lowercase hex characters).');
  if(text(config.latinFontPath,1024)&&!config.latinFontPath.toLowerCase().endsWith('.ttf'))add('latinFontPath','TrueType .ttf required.');
  if(text(config.devanagariFontPath,1024)&&!config.devanagariFontPath.toLowerCase().endsWith('.ttf'))add('devanagariFontPath','TrueType .ttf required.');
  return issues;
}
export function validatePlanCatalog(catalog){
  if(!object(catalog)||Object.keys(catalog).length<1||Object.keys(catalog).length>100)return false;
  if(!Object.values(catalog).some(p=>p?.active===true))return false;
  return Object.entries(catalog).every(([key,p])=>id(key)&&object(p)&&p.planId===key&&text(p.version,80)&&typeof p.active==='boolean'&&
    text(p.planName,160)&&p.currency==='INR'&&Number.isSafeInteger(p.basePricePaise)&&p.basePricePaise>=0&&
    Number.isSafeInteger(p.includedAuthorCopies)&&p.includedAuthorCopies>=0&&p.includedAuthorCopies<=100000&&
    nonemptyArray(p.includedServices)&&nonemptyArray(p.deliverables)&&text(p.royaltyTerms,1000)&&text(p.publishingTimeline,500));
}
const digest=b=>createHash('sha256').update(b).digest('hex');
async function boundedRead(path,max){
  const meta=await stat(path);
  if(!meta.isFile()||meta.size<1||meta.size>max)throw Error('invalid file');
  const bytes=await readFile(path);
  if(bytes.length<1||bytes.length>max)throw Error('invalid file');
  return bytes;
}
export async function loadReviewedPlanCatalog(config){
  const bytes=await boundedRead(config.planCatalogPath,256000);
  if(digest(bytes)!==config.planCatalogSha256)throw Error('Reviewed plan catalog hash mismatch.');
  const catalog=JSON.parse(bytes.toString('utf8'));
  if(!validatePlanCatalog(catalog))throw Error('Invalid reviewed plan catalog.');
  return catalog;
}
export async function inspectReleaseConfig(config){
  const issues=validateReleaseConfig(config);
  if(issues.length)return {configurationValid:false,issues,liveReleaseReady:false,cloudChecksPerformed:false};
  const add=(field,reason)=>issues.push({field,reason});
  try{
    const b=await boundedRead(config.planCatalogPath,256000);
    if(digest(b)!==config.planCatalogSha256)add('planCatalogSha256','Catalog differs from reviewed file.');
    if(!validatePlanCatalog(JSON.parse(b.toString('utf8'))))add('planCatalogPath','Invalid authoritative catalog schema; active versioned INR plans required.');
  }catch{add('planCatalogPath','Catalog unreadable or invalid JSON.');}
  try{
    const b=await boundedRead(config.legalTemplatePath,48000);
    if(digest(b)!==config.legalTemplateSha256)add('legalTemplateSha256','Template differs from reviewed file.');
    const t=b.toString('utf8').trim();
    if(t.length<100||t.includes('\uFFFD')||/\[REVIEW:[^\]]+\]/u.test(t))add('legalTemplatePath','Complete reviewed UTF-8 legal text required; remove review placeholders.');
  }catch{add('legalTemplatePath','Template unreadable or outside supported size.');}
  for(const field of ['latinFontPath','devanagariFontPath']){
    try{const b=await boundedRead(config[field],8000000);if(b.length<1000||b.readUInt32BE(0)!==0x00010000)add(field,'Invalid TrueType font header.');}
    catch{add(field,'Font unavailable.');}
  }
  return {configurationValid:issues.length===0,issues,liveReleaseReady:false,cloudChecksPerformed:false,
    remaining:['Verify staging project and bucket ownership, IAM, retention and actual hosted runtime','Verify Chromium sandbox and glyph coverage','Review signed legal terms and plan pricing with publisher','Run staging author journey, provider checks and migration assessment','Obtain release approval']};
}
