import {useState} from 'react';
import {PUBLISHING_SUBMENUS} from '../../../src/app/navigationCatalog';
import {createRoot} from 'react-dom/client';
import ConnectedPublishingRequestsView from '../../../src/features/commercial/components/ConnectedPublishingRequestsView';
import '../../../src/styles/workspace.css';
import type {PublishingRequestDocumentV1} from '../../../src/backend/contracts';
const now='2026-12-08T10:00:00.000Z';
const plan={planId:'elite_v1',planName:'Elite',version:'1',basePricePaise:399900,currency:'INR',includedServices:['Cover'],deliverables:['Cover','Typesetting'],includedAuthorCopies:5,royaltyTerms:'75%',publishingTimeline:'30 days',capturedAt:now};
const terms={standardTermsRef:'TEST',additionalServices:[],negotiatedDiscountPaise:0,customizedDeliverables:plan.deliverables,includedAuthorCopies:5,royaltyTerms:'75%',publishingTimeline:'30 days',specialConditions:'',flexiblePaymentSchedule:{mode:'full',summary:'Full payment',installments:[]},agreedTotalPaise:399900,currency:'INR',updatedAt:now,updatedByUid:'fixture',updatedByName:'Fixture'};
let draft={id:'FIXTURE-1',authorId:'FIXTURE-AUTHOR',bookTitle:'Synthetic draft book',authorName:'Demo Author',authorEmail:'demo@example.invalid',source:'offline',stage:'consultation',selectedPlanSnapshot:plan,agreementTerms:terms,agreedTotalPaise:399900,revision:3,agreementExecuted:false,requestedChanges:[],coordinatorName:'Fixture',authorPhone:'',manuscriptSummary:'',customRequirements:'',updatedAt:now,legalDraft:{text:'Clause A\nCurrent draft clause',version:1,updatedAt:now,updatedByUid:'fixture'},agreementRevisions:[{revision:2,at:now,actorUid:'fixture',actorName:'Fixture',summary:'Earlier approval',stage:'awaiting_signature',approved:true,approvedLegalText:'Clause A\nOld approved clause',approvedCanonicalSha256:'sha256:example',agreedTotalPaise:399900,terms,planAtRevision:plan}]} as PublishingRequestDocumentV1;
const waiting={...draft,id:'FIXTURE-2',bookTitle:'Synthetic waiting book',stage:'awaiting_signature',approvedRevision:3,approvedCanonicalSha256:'sha256:waiting',approvedLegalText:'Waiting approved clause',approvedSignatureOrder:'publisher_first',approvedExecutionMode:'first_party'};
const emailMode=new URLSearchParams(location.search).get('email');
let emailStatus={enabled:emailMode!=='disabled',status:'not_sent',attempt:0,updatedAt:null as string|null};
const nativeFetch=window.fetch.bind(window);
// Fixture-only mock transport: CSP still prohibits all real outgoing requests.
window.fetch=async(input,init)=>{
 const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url,location.href);
 if(url.origin!=='https://agreement-fixture.invalid')return nativeFetch(input,init);
 const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
 if(url.pathname==='/api/v1/publishing-requests')return json({items:[draft,waiting],nextCursor:null,limit:20});
 if(url.pathname==='/api/v1/author-invitations/agreement/FIXTURE-2/email'){
   if(init?.method==='POST'){
     const body=JSON.parse(String(init.body));
     if(!emailStatus.enabled)return json({code:'EMAIL_DISABLED',error:'Manual draft only'},503);
     if(body.expectedAttempt!==emailStatus.attempt||body.resend!==(emailStatus.attempt>0))return json(emailStatus);
     emailStatus={...emailStatus,attempt:emailStatus.attempt+1,status:emailMode==='unknown'?'unknown':emailStatus.attempt===0&&emailMode==='failed'?'failed':'accepted',updatedAt:now};
   }
   return json(emailStatus);
 }
 if(url.pathname==='/api/v1/agreement-plans')return json({plans:[plan]});
 if(url.pathname==='/api/v1/crm/agreement-authors/FIXTURE-1'&&init?.method==='POST')return json({request:draft});
 if(url.pathname.endsWith('/audit'))return json({events:[]});
 if(url.pathname.endsWith('/legal-draft')&&init?.method==='PATCH'){
   const body=JSON.parse(String(init.body));
   if(body.expectedDraftVersion!==draft.legalDraft?.version)return json({error:'Draft conflict',code:'DRAFT_CONFLICT'},409);
   draft={...draft,legalDraft:{text:body.text,version:body.expectedDraftVersion+1,updatedAt:now,updatedByUid:'fixture'}};
   return json({request:draft});
 }
 return json({events:[]});
};
const token=async()=> 'synthetic-fixture-only';
// The production shell supplies the selected folder through the route.
function StudioFixture(){
  const [folder,select]=useState('');
  return <main data-theme="classic" style={{maxWidth:'80rem',margin:'auto',minWidth:0,padding:12}}>
    <h1>Agreements</h1>
    <nav>{PUBLISHING_SUBMENUS.agreements.filter(item=>item.slug!=='publishing-plans').map(item=>
      <button key={item.slug} aria-pressed={folder===item.slug} onClick={()=>select(item.slug)}>{item.label}</button>)}</nav>
    <ConnectedPublishingRequestsView folder={folder} apiBaseUrl="https://agreement-fixture.invalid" getBearerToken={token}/>
  </main>;
}
createRoot(document.getElementById('root')!).render(<StudioFixture/>);
