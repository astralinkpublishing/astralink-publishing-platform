import type {AgreementRevisionSnapshotV1,AgreementTermsV1,PublishingRequestDocumentV1} from '../../../backend/contracts.ts';

export type ComparisonVersion={
 id:string;label:string;summary:string;at:string;approved:boolean;digest:string|null;
 plan:{planId:string;planName:string;version?:string;basePricePaise:number}|null;
 legalText:string|null;legalSource:'approved'|'saved_draft'|'not_captured';
 terms:AgreementTermsV1|null;amount:number;
};

/** History is deliberately not backfilled from mutable current terms or plan. */
export function comparisonVersions(request:PublishingRequestDocumentV1):ComparisonVersion[]{
 const history=[...(request.agreementRevisions??[])].sort((a,b)=>b.revision-a.revision);
 const saved=request.agreementExecuted||request.approvedCanonicalSha256?request.approvedLegalText:request.legalDraft?.text;
 const current:ComparisonVersion={
   id:'current',label:request.approvedCanonicalSha256?'Current approved v'+request.approvedRevision:'Current saved working v'+request.revision,
   summary:request.agreementExecuted?'Executed record (preview only)':'Current persisted request; unsaved edits excluded.',
   at:request.updatedAt,approved:!!request.approvedCanonicalSha256,digest:request.approvedCanonicalSha256??null,
   plan:request.selectedPlanSnapshot,legalText:typeof saved==='string'?saved:null,
   legalSource:typeof saved!=='string'?'not_captured':request.approvedCanonicalSha256||request.agreementExecuted?'approved':'saved_draft',
   terms:request.agreementTerms??null,amount:request.agreedTotalPaise,
 };
 return [current,...history.map((rev:AgreementRevisionSnapshotV1):ComparisonVersion=>({
   id:'v'+rev.revision,label:'Revision '+rev.revision+(rev.approved?' · approved':' · draft'),summary:rev.summary,at:rev.at,
   approved:rev.approved,digest:rev.approvedCanonicalSha256,
   plan:rev.planAtRevision??rev.selectedPlanSnapshot??null,
   legalText:typeof rev.approvedLegalText==='string'?rev.approvedLegalText:null,
   legalSource:typeof rev.approvedLegalText==='string'?'approved':'not_captured',
   terms:rev.terms??null,amount:rev.agreedTotalPaise,
 }))];
}
export type DiffRow={kind:'same'|'removed'|'added';text:string};
export function legalLineDiff(before:string,after:string):{rows:DiffRow[];coarse:boolean}{
 const a=before.split('\n'),b=after.split('\n');
 let prefix=0,suffix=0;
 while(prefix<a.length&&prefix<b.length&&a[prefix]===b[prefix])prefix++;
 while(suffix<a.length-prefix&&suffix<b.length-prefix&&a[a.length-1-suffix]===b[b.length-1-suffix])suffix++;
 const left=a.slice(prefix,a.length-suffix),right=b.slice(prefix,b.length-suffix);
 const rows:DiffRow[]=a.slice(0,prefix).map(text=>({kind:'same',text}));
 // Bound memory and runtime; large edits use exact changed blocks, never fabricated matches.
 const coarse=(left.length+1)*(right.length+1)>160000;
 if(coarse){
   rows.push(...left.map(text=>({kind:'removed' as const,text})),...right.map(text=>({kind:'added' as const,text})));
 }else{
   const width=right.length+1,dp=new Uint16Array((left.length+1)*width);
   for(let i=left.length-1;i>=0;i--)for(let j=right.length-1;j>=0;j--)
     dp[i*width+j]=left[i]===right[j]?1+dp[(i+1)*width+j+1]:Math.max(dp[(i+1)*width+j],dp[i*width+j+1]);
   let i=0,j=0;
   while(i<left.length||j<right.length){
     if(i<left.length&&j<right.length&&left[i]===right[j]){rows.push({kind:'same',text:left[i++]});j++;}
     else if(i<left.length&&(j>=right.length||dp[(i+1)*width+j]>=dp[i*width+j+1]))rows.push({kind:'removed',text:left[i++]});
     else rows.push({kind:'added',text:right[j++]});
   }
 }
 rows.push(...a.slice(a.length-suffix).map(text=>({kind:'same' as const,text})));
 return {rows,coarse};
}

export type CommercialChange={label:string;before:string|null;after:string|null;state:'same'|'changed'|'unknown'};
const money=(n:number)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(n/100);
const list=(values:string[])=>values.length?values.join('\n'):'None';
function fields(v:ComparisonVersion):Record<string,string|null>{
 const t=v.terms,p=v.plan;
 return {
   'Publishing plan':p?p.planName+' · '+p.planId:null,
   'Plan version':p?.version??null,
   'Base price':p?money(p.basePricePaise):null,
   'Agreed amount':money(v.amount),
   'Author copies':t?String(t.includedAuthorCopies):null,
   'Royalty terms':t?t.royaltyTerms:null,
   'Publishing timeline':t?t.publishingTimeline:null,
   'Deliverables':t?list(t.customizedDeliverables):null,
   'Additional services':t?list(t.additionalServices.map(s=>s.name+' — '+money(s.pricePaise))):null,
   'Discount':t?money(t.negotiatedDiscountPaise):null,
   'Payment schedule':t?t.flexiblePaymentSchedule.mode+' · '+t.flexiblePaymentSchedule.summary:null,
   'Installments':t?list(t.flexiblePaymentSchedule.installments.map(i=>i.label+' — '+money(i.amountPaise)+' · '+(i.dueDate??'No date')+' · '+i.trigger)):null,
   'Special conditions':t?t.specialConditions||'None':null,
   'Standard terms reference':t?t.standardTermsRef:null,
 };
}
export function commercialComparison(before:ComparisonVersion,after:ComparisonVersion):CommercialChange[]{
 const a=fields(before),b=fields(after);
 return Object.keys(a).map(label=>({label,before:a[label],after:b[label],state:a[label]===null||b[label]===null?'unknown':a[label]===b[label]?'same':'changed'}));
}
