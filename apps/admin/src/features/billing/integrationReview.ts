// Pure preflight over a synthetic, proposed normalized review contract.
// NOT an adapter for the original API, not a migration or an authorization check.
// No secrets, network, database or production writes.
export type ReviewInvoice={recordKey:string;number:string;authorId:string;agreementId:string;grossPaise:number;receivedPaise:number;creditPaise:number;duePaise:number;hidden:boolean};
export type ReviewLink={agreementId:string;authorId:string;projectId:string};
export type ReviewProject={id:string;authorId:string};
export type ReviewInput={invoices:ReviewInvoice[];links:ReviewLink[];projects:ReviewProject[]};
export type IssueCode='invalid_record'|'duplicate_record'|'duplicate_number'|'ambiguous_mapping'|'owner_mismatch'|'balance_mismatch';
const validId=(v:string)=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v)&&!v.toUpperCase().startsWith('DEMO-');
const validMoney=(n:number)=>Number.isSafeInteger(n)&&n>=0&&n<=99999999999;
export function reviewMapping(input:ReviewInput){
 const {invoices,links,projects}=input;
 const issues:{row:number;code:IssueCode}[]=[];
 const mapped:{row:number;projectId:string}[]=[];
 const counts=new Map<string,number>(),keys=new Map<string,number>();
 for(const i of invoices){const n=i.number.trim().toUpperCase();counts.set(n,(counts.get(n)||0)+1);keys.set(i.recordKey,(keys.get(i.recordKey)||0)+1)}
 for(const [row,i] of invoices.entries()){
  const issue=(code:IssueCode)=>issues.push({row:row+1,code});
  const before=issues.length;
  if(!validId(i.recordKey)||!validId(i.authorId)||!validId(i.agreementId)||!i.number.trim()||i.number.length>128||i.number.trim().toUpperCase().startsWith('DEMO-')||typeof i.hidden!=='boolean'||![i.grossPaise,i.receivedPaise,i.creditPaise,i.duePaise].every(validMoney))issue('invalid_record');
  if((keys.get(i.recordKey)||0)>1)issue('duplicate_record');
  if((counts.get(i.number.trim().toUpperCase())||0)>1)issue('duplicate_number');
  const matches=links.filter(l=>l.agreementId===i.agreementId);
  if(matches.length!==1)issue('ambiguous_mapping');
  else{
   const link=matches[0],targets=projects.filter(p=>p.id===link.projectId);
   if(targets.length!==1||!validId(link.projectId))issue('ambiguous_mapping');
   else if(link.authorId!==i.authorId||targets[0].authorId!==i.authorId)issue('owner_mismatch');
  }
  if(i.grossPaise-i.creditPaise-i.receivedPaise!==i.duePaise)issue('balance_mismatch');
  if(issues.length===before)mapped.push({row:row+1,projectId:matches[0].projectId});
 }
 return {count:invoices.length,hiddenCount:invoices.filter(i=>i.hidden).length,mapped,issues,eligibleForFurtherReview:invoices.length>0&&issues.length===0,productionEnabled:false as const};
}
export function syntheticReview(conflict:boolean):ReviewInput{
 const invoices:ReviewInvoice[]=[{recordKey:'sample_record_a',number:'SAMPLE/001',authorId:'sample_author_a',agreementId:'sample_agreement_a',grossPaise:100000,receivedPaise:40000,creditPaise:0,duePaise:60000,hidden:false},{recordKey:'sample_record_b',number:conflict?'SAMPLE/001':'SAMPLE/002',authorId:'sample_author_b',agreementId:'sample_agreement_b',grossPaise:50000,receivedPaise:0,creditPaise:0,duePaise:50000,hidden:true}];
 return {invoices,links:[{agreementId:'sample_agreement_a',authorId:'sample_author_a',projectId:'sample_project_a'},{agreementId:'sample_agreement_b',authorId:'sample_author_b',projectId:'sample_project_b'}],projects:[{id:'sample_project_a',authorId:'sample_author_a'},{id:'sample_project_b',authorId:'sample_author_b'}]};
}
