import {readVerifiedAgreementArchive} from '../../features/account/accountDocumentsClient';
import {downloadSignedAgreementPdf} from '../../features/account/authorProjectWorkspaceClient';
import {AuthorInvitation} from '../account/AuthorInvitation';
import {AuthorReceipts} from './AuthorReceipts';
import { agreementInbox, publishingSectionHref, ACCOUNT_PUBLISHING_PATH } from '../../lib/unifiedAccountRoutes';
import React,{useEffect,useRef,useState} from 'react';
import {sendEmailVerification,type User} from 'firebase/auth';
import {ChevronDown} from 'lucide-react';
import {useAuth} from '../../context/AuthContext';
import type {UserProfile} from '../../services/userOrdersService';
import {isSyntheticMobileEmail} from '../../lib/authIdentifiers';
import {PUBLIC_ZERO_TEST_PLAN_ID} from '../../data/publishingData';
import {PlanPackageIcon} from '../plans/PlanPackageIcon';
import {AstralinkLoader} from '../common/AstralinkLoader';
import {AgreementMilestones} from './AgreementMilestones';
import {canonicalDraftKey,canonicalTabStorage,readCanonicalSessionDraft,writeCanonicalSessionDraft,clearCanonicalSessionDraft} from '../../features/agreements/canonicalSessionDraft';
import {AGREEMENT_PREAMBLE_TEXT,DEFAULT_AGREEMENT_CLAUSES} from '../../../../admin/src/features/agreements/standardPublishingTerms';
import {ReturnedRequestNoticeAndResubmit} from './ReturnedRequestResubmitForm';
import {quotePromo,type PromoQuote,loadCanonicalIntakeConfig,type LinkedAuthorIdentity,loadCanonicalRequestStatuses,requestStatusLabels,submitCanonicalRequest,type CanonicalPlan,type CanonicalRequestTarget,type CanonicalRequestReceipt} from '../../features/agreements/canonicalRequestClient';

const inputClass='mt-1.5 block w-full min-h-11 min-w-0 rounded-xl border border-[#E2E6EC] px-3.5 py-2.5 text-base sm:text-sm bg-white text-[#1D1D1F] placeholder:text-[#53647C]/70 focus:border-[#0A2A66] focus:outline-none focus:ring-2 focus:ring-[#CE6C2F]/35';
const primary='inline-flex min-h-11 items-center justify-center rounded-xl bg-[#0A2A66] hover:bg-[#14377A] text-white px-5 py-2.5 text-sm font-semibold transition-colors disabled:opacity-50 cursor-pointer';
const secondary='inline-flex min-h-11 items-center justify-center rounded-xl border border-[#E2E6EC] bg-white hover:border-[#0A2A66]/35 px-4 py-2.5 text-sm font-semibold text-[#0A2A66] transition-colors disabled:opacity-50 cursor-pointer';
const ghostButton='inline-flex min-h-11 items-center justify-center rounded-xl px-3 py-2 text-xs font-medium text-[#53647C] hover:text-[#0A2A66] hover:bg-[#F5F6F8] transition-colors disabled:opacity-50 cursor-pointer';

const COMMON_BOOK_LANGUAGES=[
 'English','Hindi','Marathi','Bengali','Tamil','Telugu','Gujarati','Kannada','Malayalam','Punjabi','Urdu','Odia','Assamese','Sanskrit','Bilingual',
] as const;

const QUICK_LANGUAGES=['English','Hindi','Marathi','Bengali','Tamil','Telugu'] as const;

export const hostedIntake = import.meta.env.VITE_PUBLISHING_API_URL === 'same-origin' &&
 typeof window !== 'undefined' && window.location.protocol === 'https:'
 ? {apiUrl:window.location.origin,authorPortalUrl:agreementInbox} : null;

export function TermsPreview(){
 return <details className="rounded-xl border border-[#E2E6EC] bg-white text-sm">
  <summary className="cursor-pointer px-4 py-3.5 font-semibold text-[#0A2A66]">Preview the publishing agreement</summary>
  <div className="max-h-[45vh] space-y-4 overflow-auto border-t border-[#E2E6EC] p-4 leading-6 text-[#344561]" tabIndex={0}>
   <p>Standard terms for review. Your final agreement will include your book, plan and approved changes.</p>
   <p>{AGREEMENT_PREAMBLE_TEXT}</p>
   {DEFAULT_AGREEMENT_CLAUSES.map(c=><div key={c.id}><h4 className="font-sans font-semibold">{c.heading}</h4><p>{c.body}</p></div>)}
  </div>
 </details>;
}

function Progress({step}:{step:number}){
 return <ol aria-label="Publishing progress" className="mb-5 grid grid-cols-5 gap-1 sm:gap-3">
  {['Sign in','Book details','Agreement','Review','Payment'].map((name,i)=>
   <li key={name} aria-current={i===step?'step':undefined}
     className={'border-t-2 pt-2 text-center text-[11px] font-medium leading-tight sm:text-sm '+(i===step?'border-[#CE6C2F] text-[#AD5528]':i<step?'border-[#0A2A66] text-[#0A2A66]':'border-[#D4DCE7] text-[#53647C]')}>
    {name}
   </li>)}
 </ol>;
}

export function AgreementInbox({user}:{user:User}){
 return <section className="space-y-4 py-5">
  <div className="flex items-center justify-between gap-3"><h1 className="font-serif text-3xl">Agreements</h1>
   <a className={secondary} href="/plans">Choose a plan</a></div>
  <p className="text-sm leading-6 text-[#53647C]">Choose a plan, add your book details and send your changes for review. Your agreement will appear here before payment.</p>
  {user.emailVerified && hostedIntake ? <RequestStatuses user={user} target={hostedIntake}/> :
   <a className={secondary} href="/account">{user.emailVerified?'Open publishing records':'Verify your email on the dashboard'}</a>}
  <TermsPreview/>
 </section>;
}

function SignedCopy({user,id,origin}:{user:User;id:string;origin:string}){
 const [busy,setBusy]=useState(false);
 const [failed,setFailed]=useState(false);
 async function download(){
  if(busy)return;
  setBusy(true);setFailed(false);
  try{
   const token=await user.getIdToken();
   const revision=await readVerifiedAgreementArchive(origin,token,id);
   await downloadSignedAgreementPdf(origin,token,id,revision);
  }catch{setFailed(true);}
  finally{setBusy(false);}
 }
 return <div>
  <button type="button" className={secondary} onClick={()=>void download()} disabled={busy}>
   {busy?'Checking signed copy…':'Download signed PDF'}
  </button>
  {failed&&<p role="alert" className="mt-2 text-sm text-[#B42318]">Signed PDF unavailable. Refresh the agreement or contact Astralink.</p>}
 </div>;
}

function RequestStatuses({user,target}:{user:User;target:CanonicalRequestTarget}){
 const [result,setResult]=useState<Awaited<ReturnType<typeof loadCanonicalRequestStatuses>>|null>(null);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState(false);
 const [refresh,setRefresh]=useState(0);
 useEffect(()=>{
  let active=true;
  setLoading(true);
  setError(false);
  void user.getIdToken().then(token=>loadCanonicalRequestStatuses(target,token)).then(
   rows=>{if(active)setResult(rows);},
   ()=>{if(active){setResult(null);setError(true);}},
  ).finally(()=>{if(active)setLoading(false);});
  return ()=>{active=false;};
 },[user,target,refresh]);
 useEffect(()=>{
  const onFocus=()=>setRefresh(value=>value+1);
  window.addEventListener('focus',onFocus);
  return ()=>window.removeEventListener('focus',onFocus);
 },[]);

 return <section className="rounded-2xl bg-white border border-[#E2E6EC] p-5 space-y-3">
  <div className="flex flex-wrap items-center justify-between gap-2">
   <h3 className="font-serif text-xl font-bold text-[#0A2A66]">My publishing requests</h3>
   <button type="button" className={ghostButton} disabled={loading} onClick={()=>setRefresh(value=>value+1)}>Refresh status</button>
  </div>
  {loading&&<AstralinkLoader label="Checking request status" />}
  {error&&<p role="alert" className="text-sm text-[#B42318]">Request status is unavailable. Try refreshing.</p>}
  {!loading&&result?.requests.length===0&&<p className="text-sm text-[#53647C]">You have no publishing requests yet.</p>}
  {target===hostedIntake&&result?.requests.some(row=>row.status==='invitation_required')&&
   <div className="rounded-xl bg-slate-50 px-4 py-3 text-sm">
    <p>Use the invitation ID and private code sent to your email to open your agreement.</p>
    <AuthorInvitation key={user.uid} user={user} origin={target.apiUrl} onLinked={()=>setRefresh(n=>n+1)}/>
   </div>}
  {result&&result.requests.length>0&&<ul className="divide-y divide-[#E2E6EC]">
   {result.requests.map(row=><li key={row.agreementId} className="py-3.5 space-y-2 break-words">
    <p className="text-sm font-semibold text-[#1D1D1F]">{row.bookTitle}</p>
    <p className="text-sm text-[#53647C]">{row.planName} · {row.status==='completed'&&!row.progress?.executionVerified?'Execution verification required':requestStatusLabels[row.status]}</p>
    <AgreementMilestones progress={row.progress} status={row.status}/>
    {row.returnedNote && (
      <ReturnedRequestNoticeAndResubmit
        user={user}
        target={target}
        request={row}
        onResubmitted={() => setRefresh((value) => value + 1)}
      />
    )}
    {target===hostedIntake&&row.status==="completed"&&row.progress?.executionVerified&&<>
      <SignedCopy key={'pdf:'+user.uid+':'+row.agreementId} user={user} id={row.agreementId} origin={target.apiUrl}/>
      <AuthorReceipts key={user.uid+":"+row.agreementId} user={user} id={row.agreementId}/>
    </>}
    {row.status!=='closed'&&(target!==hostedIntake||['ready','completed','changes_requested'].includes(row.status))&&<a className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4 text-[#0A2A66]" href={target===hostedIntake?publishingSectionHref(ACCOUNT_PUBLISHING_PATH,'agreements',undefined,row.agreementId):target.authorPortalUrl}>{row.progress?.executionVerified?'View agreement and payment details':row.status==='ready'?'Review agreement':row.status==='changes_requested'?'View requested changes':'Track agreement'}</a>}
   </li>)}
  </ul>}
  {result?.truncated&&<p className="text-sm text-[#53647C]">Contact the publishing team for help finding older requests.</p>}
 </section>;
}

export function CanonicalPublishingRequestFlow({target,initialPlanId}:{target:CanonicalRequestTarget;initialPlanId:string}){
 const {user,userProfile,authReady,openAuthModal}=useAuth();
 if(!authReady)return <AstralinkLoader label="Checking your account" />;
 if(target===hostedIntake && !user) return <>
  <Progress step={0}/>
  <div className="mb-6 space-y-2"><TermsPreview/></div>
  <section className="rounded-2xl border border-[#E4DFD6] bg-white p-6 sm:p-8 space-y-5 shadow-[0_18px_48px_-34px_rgba(20,24,36,0.16)]">
   <div className="space-y-2">
    <h2 className="font-serif text-2xl font-medium text-[#141824]">Sign in to save your book details</h2>
    <p className="text-sm leading-relaxed text-[#5B6472]">Your publishing request and agreement stay linked safely to your author account. No payment is requested until your agreement is approved.</p>
   </div>
   <div className="flex flex-wrap gap-2 text-xs font-medium text-[#334155]">
    <span className="rounded-full border border-[#E4DFD6] bg-[#FAF9F5] px-3 py-1.5">1. Author account</span>
    <span className="rounded-full border border-[#E4DFD6] bg-[#FAF9F5] px-3 py-1.5">2. Book details</span>
    <span className="rounded-full border border-[#E4DFD6] bg-[#FAF9F5] px-3 py-1.5">3. Review &amp; sign agreement</span>
   </div>
   <div className="flex flex-wrap items-center gap-3 pt-1">
    <button type="button" className={primary} onClick={()=>openAuthModal({initialMode:'login',reason:'Sign in or create your author account to continue with your selected publishing plan.'})}>Continue with Author Account</button>
    <button type="button" className={secondary} onClick={()=>openAuthModal({initialMode:'register',reason:'Create your author account to start your publishing request.'})}>Create new account</button>
   </div>
  </section>
 </>;
 if(target===hostedIntake && (!user?.email||isSyntheticMobileEmail(user.email)))return <section className="space-y-4">
  <p>This plan needs a verified email. Use your Google or email account to continue.</p>
  <button type="button" className={primary} onClick={()=>openAuthModal({initialMethod:'email'})}>Use another account</button>
 </section>;
 if(!user||!user.email||isSyntheticMobileEmail(user.email))return <section className="bg-white rounded-2xl border border-[#E2E6EC] p-6 space-y-4 max-w-xl mx-auto"><h2 className="font-serif text-2xl font-bold text-[#0A2A66]">Sign in</h2><p className="text-sm text-[#53647C]">Use a verified email address to continue.</p><button className={primary} onClick={()=>openAuthModal({initialMethod:'email',reason:'Sign in with your email for your publishing request.'})}>Sign in</button></section>;
 return <RequestForm key={user.uid+':'+initialPlanId} user={user} userProfile={userProfile} target={target} initialPlanId={initialPlanId}/>;
}

function RequestForm({user,userProfile,target,initialPlanId}:{user:User;userProfile:UserProfile|null;target:CanonicalRequestTarget;initialPlanId:string}){
 const draftKey=canonicalDraftKey(user.uid,target.apiUrl,initialPlanId);
 const [restored]=useState(()=>user.emailVerified?readCanonicalSessionDraft(canonicalTabStorage(),draftKey):null);
 const [rememberDraft,setRememberDraft]=useState(Boolean(restored)),[draftStorageFailed,setDraftStorageFailed]=useState(false);
 const [verified,setVerified]=useState(user.emailVerified),[plans,setPlans]=useState<CanonicalPlan[]>([]),[planId,setPlanId]=useState(target===hostedIntake?initialPlanId:restored?.planId??'');
 const [name,setName]=useState(restored?.name??userProfile?.displayName??user.displayName??'');
 const [phone,setPhone]=useState(restored?.phone??userProfile?.phone??userProfile?.whatsapp??'');
 const [title,setTitle]=useState(restored?.title??'');
 const [language,setLanguage]=useState(restored?.language??'');
 const [genre,setGenre]=useState(restored?.genre??'');
 const [pages,setPages]=useState(restored?.pages??'');
 const [requirements,setRequirements]=useState(restored?.requirements??'');
 const [loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[reload,setReload]=useState(0),[receipt,setReceipt]=useState<CanonicalRequestReceipt|null>(null);
 const [linkedAuthor,setLinkedAuthor]=useState<LinkedAuthorIdentity|null>(null);
 const attempt=useRef<{body:string;key:string}|null>(null),submitting=useRef(false);
 const profilePrefilledRef=useRef({name:false,phone:false,billing:false});
 const [changePlan,setChangePlan]=useState(false);
 const [agreementPlan,setAgreementPlan]=useState<{id:string;version:string}|null>(null);
 const [usesPenName,setUsesPenName]=useState(restored?.usesPenName??false),[penName,setPenName]=useState(restored?.penName??'');
 const [billingAddress,setBillingAddress]=useState(userProfile?.billingAddress??'');
 const [planComment,setPlanComment]=useState(restored?.planComment??''),[agreementComment,setAgreementComment]=useState(restored?.agreementComment??'');

 // Pre-fill empty account fields from the signed-in profile once loaded without overwriting restored drafts or edits.
 useEffect(()=>{
  if(!userProfile)return;
  if(!linkedAuthor&&!profilePrefilledRef.current.name&&!restored?.name&&!name.trim()&&userProfile.displayName?.trim()){
   setName(userProfile.displayName.trim());
   profilePrefilledRef.current.name=true;
  }
  const savedPhone=(userProfile.phone||userProfile.whatsapp||'').trim();
  if(!profilePrefilledRef.current.phone&&!restored?.phone&&!phone.trim()&&savedPhone){
   setPhone(savedPhone);
   profilePrefilledRef.current.phone=true;
  }
  if(!profilePrefilledRef.current.billing&&!billingAddress.trim()&&userProfile.billingAddress?.trim()){
   setBillingAddress(userProfile.billingAddress.trim());
   profilePrefilledRef.current.billing=true;
  }
 },[userProfile,linkedAuthor,restored,name,phone,billingAddress]);

 useEffect(()=>{
  if(!verified)return;
  let current=true;setLoading(true);setError('');
  void user.getIdToken().then(token=>loadCanonicalIntakeConfig(target,token)).then(({plans:rows,linkedAuthor:linked})=>{
   if(!current)return;
   setPlans(rows);
   setPlanId(old=>old||initialPlanId);
   setLinkedAuthor(linked);
   if(linked?.name){
    setName(linked.name);
    if(linked.phone)setPhone(old=>old.trim()||linked.phone||'');
   }
  },()=>{if(current){setPlans([]);setError('Current publishing plans could not be loaded. Please retry.');}}).finally(()=>{if(current)setLoading(false);});
  return ()=>{current=false;};
 },[user,target,verified,initialPlanId,reload]);

 const selected=plans.find(p=>p.planId===planId);
 const [promoText,setPromoText]=useState('');
 const [applied,setApplied]=useState<(PromoQuote & {uid:string})|null>(null);
 const code=promoText.trim().toUpperCase();
 const quote=selected&&applied&&applied.uid===user.uid&&applied.code===code&&applied.planId===planId&&
  applied.planVersion===selected.version&&applied.originalPaise===selected.basePricePaise?applied:null;
 const money=(paise:number)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(paise/100);
 const savings=quote&&<p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">
  {quote.code} · {money(quote.originalPaise)} − {money(quote.discountPaise)} discount · <strong>Net {money(quote.payablePaise)}</strong>
  {quote.test&&' · Internal simulation only. No commercial services.'}
 </p>;
 async function applyCode(){
  if(!selected||!code||busy)return;
  setBusy(true);setError('');setApplied(null);
  try{setApplied({...await quotePromo(target,await user.getIdToken(),selected,code),uid:user.uid});}
  catch(err){setError(err instanceof Error?err.message:'Check your promo code.');}
  finally{setBusy(false);}
 }
 useEffect(()=>{
  const storage=canonicalTabStorage();
  if(!rememberDraft||receipt){clearCanonicalSessionDraft(storage,draftKey);setDraftStorageFailed(false);return;}
  if(!verified)return;
  setDraftStorageFailed(!writeCanonicalSessionDraft(storage,draftKey,{planId,name,phone,title,language,genre,pages,requirements,usesPenName,penName:usesPenName?penName:'',planComment,agreementComment}));
 },[draftKey,rememberDraft,receipt,verified,planId,name,phone,title,language,genre,pages,requirements,usesPenName,penName,planComment,agreementComment]);

 const agreementStage=agreementPlan!==null;
 useEffect(()=>{
  if(target===hostedIntake) window.scrollTo({top:0,behavior:'instant'});
 },[agreementStage,receipt,target,verified]);
 const currentPlanMatches=Boolean(selected&&agreementPlan&&selected.planId===agreementPlan.id&&selected.version===agreementPlan.version);

 async function verify(send:boolean){
  if(busy)return;setBusy(true);setError('');setNotice('');
  try{
   if(send){await sendEmailVerification(user);setNotice('Verification email sent. Open it, then return and check verification.');}
   else{await user.reload();await user.getIdToken(true);setVerified(user.emailVerified);if(!user.emailVerified)setNotice('Your email is not yet verified. Please open the verification email.');}
  }catch{setError('Unable to check email verification. Please try again.');}finally{setBusy(false);}
 }

 async function submit(e:React.FormEvent){
  e.preventDefault();
  if(submitting.current||busy||loading||!selected||!verified)return;
  const number=pages.trim()?Number(pages):null;
  if(!name.trim()||!title.trim()||!/^\+?[0-9 ()-]{10,24}$/.test(phone.trim())||phone.replace(/\D/g,'').length<10||phone.replace(/\D/g,'').length>15||(number!==null&&(!Number.isSafeInteger(number)||number<1||number>10000))){setError('Please check your name, phone, book title and estimated pages.');return;}
  if(usesPenName&&!penName.trim()){setError('Enter your pen name.');return;}
  if(code&&!quote){setAgreementPlan(null);setError("Apply or remove the promo code to continue.");return;}
  if(!agreementStage){setAgreementPlan({id:selected.planId,version:selected.version});setError('');return;}
  if(!currentPlanMatches){setAgreementPlan(null);setError('The selected plan changed. Review the latest details before submitting.');return;}
  const manuscriptSummary=[language.trim()?'Language: '+language.trim():'',genre.trim()?'Genre: '+genre.trim():'',number?'Pages: '+number:'',usesPenName?'Pen name: '+penName.trim():''].filter(Boolean).join(' · ');
  const input={...(quote?{promoCode:quote.code,promoRevision:quote.revision}:{}),planId:selected.planId,planVersion:selected.version,authorName:name.trim(),authorPhone:phone.trim(),...(usesPenName?{penName:penName.trim()}:{}),...(billingAddress.trim()?{billingAddress:billingAddress.trim()}:{}),bookTitle:title.trim(),language:language.trim(),...(genre.trim()?{genre:genre.trim()}:{}),pageCount:number,requirements:requirements.trim(),...(manuscriptSummary?{manuscriptSummary}:{}),...(planComment.trim()?{planCustomizationComment:planComment.trim()}:{}),...(agreementComment.trim()?{agreementCustomizationComment:agreementComment.trim()}:{})};
  const body=JSON.stringify(input);
  if(attempt.current?.body!==body)attempt.current={body,key:crypto.randomUUID()};
  const key=attempt.current.key;submitting.current=true;setBusy(true);setError('');
  try{const token=await user.getIdToken();const result=await submitCanonicalRequest(target,token,input,key);clearCanonicalSessionDraft(canonicalTabStorage(),draftKey);setReceipt(result);}
  catch(err){setError(err instanceof Error?err.message:'Unable to confirm your request. Please retry.');}
  finally{submitting.current=false;setBusy(false);}
 }

 if(receipt)return <div className="space-y-4">
  {target===hostedIntake&&<Progress step={3}/>}
  <section className="rounded-2xl bg-white border border-[#E2E6EC] p-6 space-y-3"><h2 className="font-serif text-2xl font-bold text-[#0A2A66]">Request sent for review</h2><p className="text-sm text-[#1D1D1F]">Our editorial team will review your request and prepare your publishing agreement.</p><p className="text-sm text-[#53647C] break-words">{receipt.bookTitle} · {receipt.planName}</p><div className="flex flex-wrap gap-2.5 pt-1"><a className={primary} href={target.authorPortalUrl}>Track agreement</a><a className={secondary} href="/account">View in My Account</a></div><p className="text-xs text-[#53647C]">Sign in with the same verified email. No payment has been collected.</p></section>
  <RequestStatuses user={user} target={target}/>
 </div>;

 return <>{target===hostedIntake&&<Progress step={!verified?0:agreementStage?2:1}/>}
 <section className="rounded-2xl bg-white border border-[#E2E6EC] p-5 sm:p-8 max-w-3xl mx-auto space-y-5">
  <div className="flex flex-wrap items-start justify-between gap-2">
   <div className="space-y-1">
    <h2 className="font-serif text-2xl font-bold text-[#0A2A66]">{agreementStage?'Review your draft agreement':'Book details'}</h2>
    <p className="text-xs text-[#53647C] break-all">{target!==hostedIntake&&'Test environment — use test data only · '}{user.email}</p>
   </div>
   {verified&&<button type="button" className={ghostButton} disabled={busy||loading} onClick={()=>{setAgreementPlan(null);setReload(x=>x+1);}}>Refresh plans</button>}
  </div>
  {!verified?<div className="space-y-3"><p className="text-sm text-[#1D1D1F]">Verify this email address to continue.</p><div className="flex flex-wrap gap-2"><button className={primary} disabled={busy} onClick={()=>void verify(true)}>Send verification email</button><button className={secondary} disabled={busy} onClick={()=>void verify(false)}>I have verified my email</button></div></div>:<form onSubmit={submit} className="space-y-5"><fieldset disabled={busy||loading} className="space-y-5 min-w-0">
   {!agreementStage?<><section className="space-y-2" aria-label="Publishing plan">
   {selected&&!changePlan?<div className="flex items-center gap-3 rounded-xl border border-[#E2E6EC] p-3.5"><PlanPackageIcon planId={selected.planId.toLowerCase().replace(/^starlight$/,'starlite')} size={36}/><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><strong className="text-[#0A2A66]">{selected.planName}</strong>{selected.isInternalTestPlan&&<span className="text-xs font-medium text-[#AD5528]">{selected.planId===PUBLIC_ZERO_TEST_PLAN_ID?'· ₹0 Testing Plan':'· Internal test'}</span>}</div><p className="text-sm tabular-nums text-[#53647C]">{new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(selected.basePricePaise/100)}</p></div>{target!==hostedIntake&&<button type="button" className="min-h-11 px-2 text-sm font-semibold text-[#0A2A66] underline underline-offset-4 cursor-pointer" onClick={()=>setChangePlan(true)}>Change</button>}</div>:<fieldset className="space-y-2"><legend className="mb-2 text-sm font-semibold text-[#0A2A66]">Choose your plan</legend>{plans.map(p=><label key={p.planId} className={'flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border p-3.5 transition-colors '+(planId===p.planId?'border-[#0A2A66] bg-[#F5F6F8]':'border-[#E2E6EC] hover:border-[#0A2A66]/40')}><input type="radio" name="canonical-plan" value={p.planId} checked={planId===p.planId} onChange={()=>setPlanId(p.planId)} className="size-4 accent-[#0A2A66]"/><PlanPackageIcon planId={p.planId.toLowerCase().replace(/^starlight$/,'starlite')} size={30}/><span className="min-w-0 flex-1 font-medium text-[#1D1D1F]">{p.planName}{p.isInternalTestPlan&&<span className="ml-2 text-xs font-medium text-[#AD5528]">{p.planId===PUBLIC_ZERO_TEST_PLAN_ID?'· ₹0 Testing Plan':'· Internal test'}</span>}</span><span className="text-sm font-semibold tabular-nums text-[#0A2A66]">{new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(p.basePricePaise/100)}</span></label>)}{selected&&<button type="button" className={secondary} onClick={()=>setChangePlan(false)}>Done</button>}</fieldset>}
   </section>
   {!selected&&<p className="text-xs text-[#53647C]">{planId&&!loading?'The requested plan is unavailable. Choose a current package to continue.':'Select an available plan.'}</p>}
   {selected&&<p className="text-xs text-[#53647C]">{selected.planId===PUBLIC_ZERO_TEST_PLAN_ID?'₹0 Testing Plan: complete the full agreement review, digital signing, and instant ₹0 workspace activation without payment.':selected.isInternalTestPlan?'Internal Test Plan (₹0, non-production only): requires Admin review, both signatures, and zero-due test settlement. Excluded from commercial billing and GST invoices.':'Final charges are confirmed in your agreement before any payment is requested.'}</p>}
   <div className="space-y-3.5 border-t border-[#E2E6EC] pt-4">
    <h3 className="text-base font-semibold text-[#0A2A66]">Author details</h3>
    <div className="space-y-1">
     <div className="flex flex-wrap items-center justify-between gap-2">
      <label className="text-sm font-medium text-[#1D1D1F]" htmlFor="canonical-author-name">Full legal name</label>
      {linkedAuthor && (
       <span className="inline-flex items-center rounded-full bg-[#EEF3FB] px-2 py-0.5 text-[11px] font-semibold text-[#0A2A66]">
        Linked to your account
       </span>
      )}
     </div>
     <input
      id="canonical-author-name"
      className={inputClass + (linkedAuthor ? ' cursor-not-allowed bg-[#F8FAFC] text-[#475569]' : '')}
      required
      maxLength={160}
      autoComplete="name"
      readOnly={Boolean(linkedAuthor)}
      value={linkedAuthor ? linkedAuthor.name : name}
      onChange={e=>{ if(!linkedAuthor) setName(e.target.value); }}
     />
     {linkedAuthor && (
      <p className="text-xs text-[#53647C]">
       Legal name and email are linked to your verified author account. Use Pen name below for a book pen name, or edit your profile in My Profile.
      </p>
     )}
    </div>
    <label className="block text-sm font-medium text-[#1D1D1F]">
     Account email <span className="font-normal text-[#53647C]">(verified)</span>
     <input
      type="email"
      readOnly
      value={linkedAuthor?.email || user.email || ''}
      className={inputClass + ' cursor-not-allowed bg-[#F8FAFC] text-[#475569]'}
     />
    </label>
    <label className="block text-sm font-medium text-[#1D1D1F]">Mobile number<input className={inputClass} type="tel" autoComplete="tel" required maxLength={24} value={phone} onChange={e=>setPhone(e.target.value)}/></label>
    <label className="flex min-h-11 items-center gap-2.5 text-sm text-[#1D1D1F] cursor-pointer"><input type="checkbox" className="size-4 accent-[#0A2A66]" checked={usesPenName} onChange={e=>setUsesPenName(e.target.checked)}/>I publish under a pen name</label>
    {usesPenName&&<label className="block text-sm font-medium text-[#1D1D1F]">Pen name<input className={inputClass} required maxLength={120} value={penName} onChange={e=>setPenName(e.target.value)}/></label>}
    <label className="block text-sm font-medium text-[#1D1D1F]">Billing address <span className="font-normal text-[#53647C]">(optional)</span><textarea className={inputClass} rows={3} maxLength={400} value={billingAddress} onChange={e=>setBillingAddress(e.target.value)}/></label>
   </div>
   <div className="space-y-3.5 border-t border-[#E2E6EC] pt-4">
    <h3 className="text-base font-semibold text-[#0A2A66]">Book information</h3>
    <div>
     <label className="block text-sm font-medium text-[#1D1D1F]" htmlFor="canonical-book-title">Book title</label>
     <input id="canonical-book-title" aria-describedby="canonical-book-title-hint" className={inputClass} required maxLength={240} value={title} onChange={e=>setTitle(e.target.value)} placeholder="e.g. Echoes of Dawn"/>
     <p id="canonical-book-title-hint" className="mt-1.5 text-xs text-[#53647C]">A working title is fine — you can finalize it later with our editorial team.</p>
    </div>
    <div>
     <label className="block text-sm font-medium text-[#1D1D1F]" htmlFor="canonical-book-language">Language <span className="font-normal text-[#53647C]">(optional)</span></label>
     <input id="canonical-book-language" list="canonical-book-languages" className={inputClass} maxLength={80} value={language} onChange={e=>setLanguage(e.target.value)} placeholder="Search or enter language (e.g. English, Hindi)"/>
     <datalist id="canonical-book-languages">
      {COMMON_BOOK_LANGUAGES.map(lang=><option key={lang} value={lang}/>)}
     </datalist>
     <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Common book languages">
      {QUICK_LANGUAGES.map(lang=>{
       const active=language.trim().toLowerCase()===lang.toLowerCase();
       return <button key={lang} type="button" onClick={()=>setLanguage(lang)} className={'min-h-9 rounded-lg border px-2.5 text-xs font-medium transition-colors cursor-pointer '+(active?'border-[#0A2A66] bg-[#0A2A66] text-white':'border-[#E2E6EC] bg-[#F8FAFC] text-[#53647C] hover:border-[#0A2A66]/40 hover:text-[#0A2A66]')}>{lang}</button>;
      })}
     </div>
    </div>
    <label className="block text-sm font-medium text-[#1D1D1F]">Genre <span className="font-normal text-[#53647C]">(optional)</span><input className={inputClass} maxLength={100} value={genre} onChange={e=>setGenre(e.target.value)}/></label>
    <label className="block text-sm font-medium text-[#1D1D1F]">Estimated pages <span className="font-normal text-[#53647C]">(optional)</span><input className={inputClass} type="number" min="1" max="10000" value={pages} onChange={e=>setPages(e.target.value)}/></label>
    <label className="block text-sm font-medium text-[#1D1D1F]">Other requirements <span className="font-normal text-[#53647C]">(optional)</span><textarea className={inputClass} rows={3} maxLength={1500} value={requirements} onChange={e=>setRequirements(e.target.value)}/></label>
   </div>
   <label className="flex items-start gap-2.5 text-sm text-[#53647C] cursor-pointer"><input type="checkbox" className="mt-1 size-4 accent-[#0A2A66]" checked={rememberDraft} onChange={e=>setRememberDraft(e.target.checked)}/><span>Remember this draft in this browser tab (up to two hours). Includes your contact and book details and comments, not your billing address. Avoid this on a shared device.</span></label>
   {restored&&<p className="text-xs text-[#53647C]">Draft restored. Review current plan details and re-enter your billing address if needed.</p>}
   {draftStorageFailed&&<p role="status" className="text-xs text-[#B42318]">This browser could not save the draft.</p>}
   {selected&&((!selected.testEnvironmentOnly&&!selected.isInternalTestPlan&&selected.basePricePaise>0)||code)&&<div className="space-y-2">
    <div className="flex flex-wrap items-end gap-2">
     <label className="flex-1 text-sm font-medium">Promo code (optional)
      <input className={inputClass} maxLength={32} autoComplete="off" value={promoText} disabled={busy}
       onChange={e=>{setPromoText(e.target.value);setApplied(null);setError('');}}/>
     </label>
     <button className={secondary} type="button" disabled={busy||loading||!code} onClick={()=>void applyCode()}>Apply</button>
    </div>
    {savings}
    {code&&<button className={ghostButton} type="button" disabled={busy} onClick={()=>{setPromoText('');setApplied(null);setError('');}}>Remove code</button>}
   </div>}
   <button className={primary} type="submit" disabled={!selected||busy||loading}>Continue to agreement</button>
   </>:<>
   {savings}
   <p className="rounded-xl border border-[#E2E6EC] bg-[#F8FAFC] px-4 py-3 text-sm text-[#53647C]">Draft for publisher review — not a signed agreement. No payment is collected while our team reviews your request.</p>

   <details open className="group rounded-xl border border-[#E2E6EC] bg-white">
    <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3.5">
     <div>
      <h3 className="text-sm font-semibold text-[#0A2A66]">1. Your publishing plan</h3>
      <p className="text-xs text-[#53647C]">Services, price, and included benefits</p>
     </div>
     <ChevronDown className="size-4 shrink-0 text-[#53647C] transition-transform group-open:rotate-180" aria-hidden="true"/>
    </summary>
    <div className="space-y-2.5 border-t border-[#E2E6EC] px-4 py-4">
     {selected&&currentPlanMatches?<><div className="flex items-center gap-3"><PlanPackageIcon planId={selected.planId.toLowerCase().replace(/^starlight$/,'starlite')} size={36}/><strong className="text-[#0A2A66]">{selected.planName}</strong><span className="text-sm font-semibold tabular-nums text-[#1D1D1F]">{new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format((quote?.payablePaise??selected.basePricePaise)/100)}</span></div>
     <p className="text-sm font-medium text-[#1D1D1F]">{title} · {name}</p>
     {usesPenName&&<p className="text-sm text-[#53647C]">Pen name: {penName.trim()}</p>}
     {Array.isArray(selected.includedServices)&&<ul className="list-disc pl-5 text-sm text-[#1D1D1F] space-y-1">{selected.includedServices.map((item,index)=><li key={index}>{item}</li>)}</ul>}
     {Array.isArray(selected.deliverables)&&selected.deliverables.length>0&&<><h4 className="pt-1 text-sm font-medium text-[#0A2A66]">Deliverables</h4><ul className="list-disc pl-5 text-sm text-[#1D1D1F] space-y-1">{selected.deliverables.map((item,index)=><li key={index}>{item}</li>)}</ul></>}
     <p className="text-sm text-[#53647C]">Author copies: {selected.includedAuthorCopies??'Not specified'}</p>
     {selected.royaltyTerms&&<p className="text-sm text-[#53647C]">{selected.royaltyTerms}</p>}
     {selected.publishingTimeline&&<p className="text-sm text-[#53647C]">{selected.publishingTimeline}</p>}
     <p className="text-xs text-[#53647C]">Final amount and payment schedule are confirmed by the publisher in the approved agreement.</p></>:<p role="alert" className="text-sm text-[#B42318]">Plan details changed or are unavailable. Return to Book details.</p>}
    </div>
   </details>

   <details open className="group rounded-xl border border-[#E2E6EC] bg-white">
    <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3.5">
     <div>
      <h3 className="text-sm font-semibold text-[#0A2A66]">2. Publishing terms</h3>
      <p className="text-xs text-[#53647C]">Copyright, royalties, and responsibilities</p>
     </div>
     <ChevronDown className="size-4 shrink-0 text-[#53647C] transition-transform group-open:rotate-180" aria-hidden="true"/>
    </summary>
    <div className="max-w-[68ch] space-y-3 border-t border-[#E2E6EC] px-4 py-4 font-serif text-sm leading-[1.85] text-[#1D1D1F]">
     <p>{AGREEMENT_PREAMBLE_TEXT}</p>
     {DEFAULT_AGREEMENT_CLAUSES.map(clause=><div key={clause.id} className="space-y-1"><h4 className="font-sans text-sm font-semibold text-[#0A2A66]">{clause.heading}</h4><p>{clause.body}</p></div>)}
    </div>
   </details>

   <details open={Boolean(planComment.trim())} className="group rounded-xl border border-[#E2E6EC] bg-white">
    <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3.5">
     <div>
      <h3 className="text-sm font-semibold text-[#0A2A66]">3. Changes to your plan</h3>
      <p className="text-xs text-[#53647C]">Optional requests and custom services{planComment.trim()?' · Draft note added':''}</p>
     </div>
     <ChevronDown className="size-4 shrink-0 text-[#53647C] transition-transform group-open:rotate-180" aria-hidden="true"/>
    </summary>
    <div className="border-t border-[#E2E6EC] px-4 py-4">
     <label className="block text-sm font-medium text-[#1D1D1F]">Package comments <span className="font-normal text-[#53647C]">(optional)</span><textarea className={inputClass} rows={3} maxLength={2000} value={planComment} onChange={e=>setPlanComment(e.target.value)} placeholder="Request extra author copies, editing support, or custom services"/></label>
    </div>
   </details>

   <details open={Boolean(agreementComment.trim())} className="group rounded-xl border border-[#E2E6EC] bg-white">
    <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3.5">
     <div>
      <h3 className="text-sm font-semibold text-[#0A2A66]">4. Changes to your agreement</h3>
      <p className="text-xs text-[#53647C]">Discuss any terms with our team{agreementComment.trim()?' · Draft note added':''}</p>
     </div>
     <ChevronDown className="size-4 shrink-0 text-[#53647C] transition-transform group-open:rotate-180" aria-hidden="true"/>
    </summary>
    <div className="border-t border-[#E2E6EC] px-4 py-4">
     <label className="block text-sm font-medium text-[#1D1D1F]">Agreement comments <span className="font-normal text-[#53647C]">(optional)</span><textarea className={inputClass} rows={3} maxLength={2000} value={agreementComment} onChange={e=>setAgreementComment(e.target.value)} placeholder="Ask questions or suggest changes to any clause"/></label>
    </div>
   </details>

   <div className="space-y-2 pt-1">
    <div className="flex flex-wrap gap-2.5"><button type="button" className={secondary} onClick={()=>{setAgreementPlan(null);setError('');}}>Edit book details</button><button className={primary} type="submit" disabled={!currentPlanMatches||busy||loading}>{busy?'Sending…':'Send for review'}</button></div>
    <p className="text-xs text-[#53647C]">No payment is collected while our team reviews your request.</p>
   </div>
   </>}
  </fieldset></form>}
  {loading&&<AstralinkLoader label="Loading plans" />}{notice&&<p role="status" className="text-sm text-[#166534]">{notice}</p>}{error&&<p role="alert" className="text-sm text-[#B42318]">{error}</p>}
  <div className="flex flex-wrap gap-3 text-sm"><a className="inline-flex min-h-11 items-center font-medium underline underline-offset-4 text-[#0A2A66]" href={target.authorPortalUrl}>My agreements</a></div>
  {verified&&target!==hostedIntake&&<RequestStatuses user={user} target={target}/>}
 </section></>;
}
